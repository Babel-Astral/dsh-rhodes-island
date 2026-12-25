/**
 * dsh-rhodes-island — Host half.
 *
 * 浏览器半做不到的三件事，都在这里：
 *   1. 读写背景图路径（浏览器读不到本地路径），并把图片字节通过 DSH 的 web 传输层发出去；
 *   2. 在服务端把样式表注入 index.html —— 这是「首屏就是罗德岛」的关键，
 *      客户端模块要晚一两秒才到，只靠它会有一次明显的闪白/闪原色；
 *   3. 把设置页写入的偏好落盘到 $DSH_HOME/dsh-rhodes-island/config.json。
 *
 * 两份配置来源，后者覆盖前者：
 *   - profile 的 cordis.patch.yml 里该行的 config（高级写法）；
 *   - 设置页写入的 config.json。
 *
 * 刻意零运行时依赖：插件以 link:/file: 安装时，import 是从它自己的真实目录解析的，
 * 一个只存在于 DSH 安装目录里的包会 ERR_MODULE_NOT_FOUND 并把整个 profile 拖下水。
 *
 * @module dsh-rhodes-island
 */

import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 本包目录的绝对路径；内置背景图从这里解析，所以 link/npm/tarball 三种装法行为一致。 */
const PACKAGE_DIR = resolve(fileURLToPath(new URL('./', import.meta.url)))

/** 路由命名空间。写成绝对路径，HTTP 与 Electron IPC 桥下都是同一个字符串。 */
const ROUTE_BASE = '/dsh-rhodes-island'
const CONFIG_ROUTE = `${ROUTE_BASE}/config.json`
const SAVE_ROUTE = `${ROUTE_BASE}/config`
const IMAGE_ROUTE = `${ROUTE_BASE}/background`

/** DSH home 下存放本插件状态文件的目录名。 */
const STATE_DIRNAME = 'dsh-rhodes-island'

/** 包内自带的背景图。 */
const BUNDLED_IMAGE = join(PACKAGE_DIR, 'assets', 'background.png')

/** 会被服务出去的图片扩展名 → MIME。 */
const IMAGE_FORMATS = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

/** 单张背景图的大小上限，防一个手滑写错的路径把内存吃干。 */
const MAX_IMAGE_BYTES = 64 * 1024 * 1024

/** 存下来的路径长度上限。 */
const MAX_PATH_LENGTH = 4096

/**
 * 文档化的默认值。
 *
 * 刻意用普通对象而不是 schema：本包必须零依赖解析，所以每个字段都在
 * {@link normalizeConfig} 里做强制转换 —— 一个坏值只降级一项设置，不会拒绝启动。
 */
export const DEFAULTS = {
  /** 总开关。关掉后注入的 CSS 全部撤掉，界面回到 DSH 原样。 */
  enabled: true,
  /** 是否显示背景图。关掉只留配色，适合想保留罗德岛色调但不要图的人。 */
  background: true,
  /** 自定义背景图路径；`undefined` = 用包内自带的那张。 */
  image: undefined,
  /** 背景模糊，px。0 = 不模糊（也不加 filter，省一次合成开销）。 */
  blur: 0,
  /** 背景暗化强度 0..0.9。图是深色的，但仍需要压一层才压得住亮部。 */
  scrim: 0.5,
  /** 面板不透明度 0.3..1。越低背景越透，可读性越依赖 scrim。 */
  panelAlpha: 0.8,
  /** 罗德岛配色（token 覆盖）。 */
  theme: true,
  /** 细网格。 */
  grid: true,
  /** 扫描线。 */
  scanlines: true,
  /** 四角 HUD 标记。 */
  corners: true,
  /** 侧边栏品牌角标。 */
  brand: true,
  /** 边缘暗角。 */
  vignette: true,
}

/**
 * 接受 `[min, max]` 内的有限数值，否则回退。
 * @param value - 配置值。
 * @param fallback - 默认值。
 * @param min - 含下界。
 * @param max - 含上界。
 * @returns 被接受的数值。
 */
function clampNumber(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, min), max)
}

/**
 * 接受布尔值，否则回退。
 * @param value - 配置值。
 * @param fallback - 默认值。
 * @returns 被接受的布尔值。
 */
function boolOf(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/**
 * 把原始配置强制成有效设置。
 * @param raw - 合并后的配置对象。
 * @returns 每一项都存在且合法的有效配置。
 */
export function normalizeConfig(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    enabled: boolOf(input.enabled, DEFAULTS.enabled),
    background: boolOf(input.background, DEFAULTS.background),
    // `undefined` 保留原义，表示「没选过」→ 用内置图。空串表示「明确不用图」。
    image: typeof input.image === 'string' ? input.image.slice(0, MAX_PATH_LENGTH) : undefined,
    blur: clampNumber(input.blur, DEFAULTS.blur, 0, 40),
    scrim: clampNumber(input.scrim, DEFAULTS.scrim, 0, 0.9),
    panelAlpha: clampNumber(input.panelAlpha, DEFAULTS.panelAlpha, 0.3, 1),
    theme: boolOf(input.theme, DEFAULTS.theme),
    grid: boolOf(input.grid, DEFAULTS.grid),
    scanlines: boolOf(input.scanlines, DEFAULTS.scanlines),
    corners: boolOf(input.corners, DEFAULTS.corners),
    brand: boolOf(input.brand, DEFAULTS.brand),
    vignette: boolOf(input.vignette, DEFAULTS.vignette),
  }
}

/** @returns 路径的小写扩展名，不含点。 */
function extensionOf(file) {
  return extname(file).replace(/^\./, '').toLowerCase()
}

/** @returns 路径的最后一段。 */
function baseName(file) {
  return file.slice(file.lastIndexOf(sep) + 1)
}

/**
 * 描述要作为背景的那个文件，或说明它为什么不能用。
 *
 * 三种输入状态：
 *   - `undefined` —— 从没选过，内置图顶上；
 *   - `''` —— 用户明确清空了，不显示背景图，且内置图不得替补（否则「清空」是假的）；
 *   - 路径 —— 解析并校验。
 *
 * @param image - 有效配置里的 `image`。
 * @param dshHome - DSH home 绝对路径。
 * @returns `{ configured: false }` 表示不该显示背景，否则是一个描述对象（可能带 `problem`）。
 */
export function resolveImage(image, dshHome) {
  if (typeof image === 'string' && image.trim() === '') return { configured: false, source: 'cleared' }

  const chosen = typeof image === 'string' && image.trim() !== ''
  let path
  if (chosen) {
    const reference = image.trim()
    if (reference.startsWith('~/') || reference.startsWith('~\\')) path = join(homedir(), reference.slice(2))
    else if (/^[a-zA-Z]:[\\/]/.test(reference) || reference.startsWith('/') || reference.startsWith('\\\\')) path = resolve(reference)
    else path = resolve(dshHome, reference)
  } else {
    path = BUNDLED_IMAGE
  }

  const extension = extensionOf(path)
  const mime = IMAGE_FORMATS[extension]
  const name = baseName(path)
  const source = chosen ? 'chosen' : 'bundled'

  // 存在性与「是文件」先于扩展名判断：目录或拼错的路径若被报成「格式不支持」，
  // 会把用户引到错误的问题上。只有真的是文件，格式才有意义。
  if (!existsSync(path)) {
    // 内置图缺失是打包事故，不是用户错误：退化为「不显示背景」，让 DSH 照常启动。
    if (!chosen) return { configured: false, source: 'missing-bundled' }
    return { configured: true, problem: 'missing-file', extension, path, name, source }
  }

  let stats
  try {
    stats = statSync(path)
  } catch {
    return { configured: true, problem: 'unreadable-file', extension, path, name, source }
  }
  if (!stats.isFile()) return { configured: true, problem: 'not-a-file', extension, path, name, source }
  if (mime === undefined) return { configured: true, problem: 'unsupported-format', extension, path, name, source }
  if (stats.size > MAX_IMAGE_BYTES) return { configured: true, problem: 'file-too-large', extension, path, name, source }

  return {
    configured: true,
    path,
    name,
    extension,
    mime,
    bytes: stats.size,
    mtimeMs: Math.round(stats.mtimeMs),
    source,
  }
}

/**
 * 罗德岛调色板：token → 值。
 *
 * 为什么要在 CSS 里覆盖变量而不是走 `theme.overrideTokens`：override 层只有在
 * theme 服务就绪后才存在，而它是在插件模块加载之后才跑；注入的样式表则从第一帧
 * 就在，用户看不到一次「先原色后罗德岛」的跳变。
 *
 * 覆盖写在哪里是有讲究的，不能想当然写 `:root`。DSH 的别名层实际定义在
 * `body{--dsw-alias-*}` 和 `body[data-ds-dark-theme]{--dsw-alias-*}` 上
 * （见 @deepseek-ai/dsh-client-ui-theme 的 base/design-platform 样式），
 * 而 CSS 自定义属性按「就近定义」取值：写在 html 上的值会被 body 上的定义整个盖掉，
 * 一个 token 都不会生效。所以选择器必须落到 body 上，并用
 * `html[data-rhodes="on"] body[data-ds-dark-theme]`（特异性 0,2,2）压过它。
 *
 * @param config - 有效配置。
 * @returns token 名 → CSS 值。
 */
export function palette(config) {
  const alpha = config.panelAlpha
  const f = (n) => Number(n.toFixed(3))
  const rgba = (r, g, b, a) => `rgba(${r},${g},${b},${f(a)})`
  /** 面板越往上越实一点，避免多层嵌套时颜色糊成一片。 */
  const up = (extra) => Math.min(1, alpha + extra)

  return {
    // ── 背景：基色是近黑蓝，面板半透明把背景图透出来 ──
    '--dsw-alias-bg-base': '#060a0f',
    '--dsw-alias-bg-layer-1': rgba(11, 18, 27, alpha),
    '--dsw-alias-bg-layer-2': rgba(16, 25, 36, up(0.06)),
    '--dsw-alias-bg-layer-3': rgba(21, 32, 45, up(0.10)),
    '--dsw-alias-bg-overlay': rgba(7, 12, 19, up(0.16)),
    '--dsw-alias-bg-module-platform': rgba(18, 28, 40, up(0.08)),
    '--dsw-alias-bg-multi-select': 'rgba(47,198,240,.16)',
    '--dsw-alias-bg-skeleton': 'rgba(112,198,232,.09)',
    '--dsw-alias-bg-mask-1': 'rgba(3,6,10,.55)',
    '--dsw-alias-bg-mask-2': 'rgba(3,6,10,.34)',
    '--dsw-alias-bg-mask-3': 'rgba(3,6,10,.72)',
    '--dsw-alias-bg-mask-photo': 'rgba(3,6,10,.88)',
    '--dsw-alias-bg-mask-drop': 'rgba(12,20,30,.70)',
    '--dsw-alias-bg-document-preview': '#080d14',
    '--dsw-alias-bg-document-selection': 'rgba(47,198,240,.30)',

    // ── 文字：冷白主色 + 阶梯式冷灰 ──
    '--dsw-alias-label-primary': '#e8f2f8',
    '--dsw-alias-label-primary-bluish': '#dceaf4',
    '--dsw-alias-label-primary-dimmed': 'rgba(232,242,248,.62)',
    '--dsw-alias-label-primary-inverted': '#050a10',
    '--dsw-alias-label-primary-foreground': '#050a10',
    '--dsw-alias-label-secondary': '#93aabd',
    '--dsw-alias-label-tertiary': '#6b869c',
    '--dsw-alias-label-caption': '#5a7488',
    '--dsw-alias-label-dimmed': '#4d6377',
    '--dsw-alias-label-document-preview': '#7d95a8',
    '--dsw-alias-label-shimmer': 'rgba(232,242,248,.75)',
    '--dsw-alias-label-deep-diving': '#2fc6f0',
    '--dsw-alias-label-deep-diving-shimmer': 'rgba(47,198,240,.8)',

    // ── 边框：低饱和青色描边，是罗德岛那套「细线框」的骨架 ──
    '--dsw-alias-border-l1': 'rgba(112,198,232,.20)',
    '--dsw-alias-border-l2': 'rgba(112,198,232,.38)',
    '--dsw-alias-border-l2-darkmode-thin': 'rgba(112,198,232,.24)',
    '--dsw-alias-border-l3': 'rgba(112,198,232,.46)',
    '--dsw-alias-border-l4': 'rgba(112,198,232,.58)',
    '--dsw-alias-border-inverted': 'rgba(6,10,15,.55)',
    '--dsw-alias-border-inverted2': 'rgba(6,10,15,.30)',

    // ── 状态色 ──
    '--dsw-alias-state-business-primary': '#2fc6f0',
    '--dsw-alias-state-business-tertiary': 'rgba(47,198,240,.22)',
    '--dsw-alias-state-error-primary': '#ff5d5d',
    '--dsw-alias-state-error-secondary': 'rgba(255,93,93,.22)',
    '--dsw-alias-state-success-primary': '#34d399',
    '--dsw-alias-state-success-secondary': 'rgba(52,211,153,.20)',
    '--dsw-alias-state-success-tertiary': 'rgba(52,211,153,.32)',
    '--dsw-alias-state-warn-primary': '#f5b942',
    '--dsw-alias-state-warn-secondary': 'rgba(245,185,66,.22)',
    '--dsw-alias-state-warn-tertiary': 'rgba(245,185,66,.32)',
    '--dsw-alias-state-warn-label': '#f5b942',
    '--dsw-alias-state-idle-primary': '#6c8496',

    // ── 品牌 ──
    '--dsw-alias-brand-primary': '#2fc6f0',
    '--dsw-alias-brand-primary-invert': '#06121a',
    '--dsw-alias-brand-text': '#e8f2f8',

    // ── 交互底色 ──
    '--dsw-alias-interactive-bg-hover': 'rgba(112,198,232,.10)',
    '--dsw-alias-interactive-bg-active': 'rgba(112,198,232,.18)',
    '--dsw-alias-interactive-bg-hover-solid': 'rgba(21,32,45,.92)',
    '--dsw-alias-interactive-bg-hover-accent': 'rgba(47,198,240,.16)',
    '--dsw-alias-interactive-bg-hover-danger': 'rgba(255,93,93,.16)',

    // ── 按钮 ──
    '--dsw-alias-button-primary-fill': '#2fc6f0',
    '--dsw-alias-button-primary-hover': '#5ad4f5',
    '--dsw-alias-button-primary-dimmed': 'rgba(47,198,240,.35)',
    '--dsw-alias-button-contrast-fill': '#dceaf4',
    '--dsw-alias-button-elevated-fill': rgba(21, 32, 45, up(0.12)),
    '--dsw-alias-button-floating-fill': rgba(16, 25, 36, up(0.10)),
    '--dsw-alias-button-floating-hover': 'rgba(30,45,62,.95)',
    '--dsw-alias-button-ghost-active-border': 'rgba(112,198,232,.50)',
    '--dsw-alias-button-ghost-active-fill': 'rgba(47,198,240,.14)',
    '--dsw-alias-button-ghost-active-hover': 'rgba(47,198,240,.22)',
    '--dsw-alias-button-info-fill': '#2fc6f0',
    '--dsw-alias-button-info-hover': '#5ad4f5',
    '--dsw-alias-button-tool-bar-fill': 'rgba(21,32,45,.86)',
    '--dsw-alias-button-tool-bar-fill-invisible': 'rgba(21,32,45,0)',
    '--dsw-alias-button-tool-bar-hover': 'rgba(47,198,240,.16)',

    // ── Markdown / 代码：比面板更实，长文本才读得下去 ──
    '--dsw-alias-markdown-code-block': 'rgba(4,8,13,.86)',
    '--dsw-alias-markdown-code-block-banner': 'rgba(9,15,22,.92)',
    '--dsw-alias-markdown-inline-code': 'rgba(47,198,240,.12)',
    '--dsw-alias-markdown-tag': 'rgba(47,198,240,.14)',
    '--dsw-alias-markdown-citation': 'rgba(112,198,232,.16)',
    '--dsw-alias-markdown-placeholder': 'rgba(112,198,232,.08)',
    '--dsw-alias-markdown-code-segment-selected': 'rgba(47,198,240,.22)',
    '--dsw-alias-markdown-code-segment-unselected': 'rgba(112,198,232,.08)',
    '--dsw-alias-code-diff-added': 'rgba(52,211,153,.16)',
    '--dsw-alias-code-diff-deleted': 'rgba(255,93,93,.16)',
    '--dsw-alias-file-diff-added-bg': 'rgba(52,211,153,.12)',
    '--dsw-alias-file-diff-added-gutter': 'rgba(52,211,153,.20)',
    '--dsw-alias-file-diff-added-marker': '#34d399',
    '--dsw-alias-file-diff-deleted-bg': 'rgba(255,93,93,.12)',
    '--dsw-alias-file-diff-deleted-gutter': 'rgba(255,93,93,.20)',
    '--dsw-alias-file-diff-deleted-marker': '#ff5d5d',

    // ── 浮层 ──
    '--dsw-alias-toast-bg': 'rgba(12,20,30,.95)',
    '--dsw-alias-toast-label': '#e8f2f8',
    '--dsw-alias-tooltip-bg': 'rgba(9,15,22,.96)',
    '--dsw-alias-tooltip-key-bg': 'rgba(47,198,240,.18)',
    '--dsw-alias-turn-trigger-bg': 'rgba(21,32,45,.72)',
    '--dsw-alias-turn-trigger-bg-hover': 'rgba(30,45,62,.88)',
    '--dsw-alias-switch-thumb': '#dceaf4',
    '--dsw-alias-link': '#5ad4f5',
    '--dsw-alias-menu-icon': '#8da5b8',

    // ── 滚动条 ──
    '--dsw-alias-scrollbar-bg-l1': 'rgba(47,198,240,.30)',
    '--dsw-alias-scrollbar-bg-l2': 'rgba(47,198,240,.18)',
    '--dsw-alias-scrollbar-hover-l1': 'rgba(47,198,240,.55)',
    '--dsw-alias-scrollbar-hover-l2': 'rgba(47,198,240,.34)',

    // ── specific：侧边栏、菜单、气泡这些带命名的表面 ──
    '--dsw-specific-sidebar-fill': rgba(7, 12, 19, up(0.02)),
    '--dsw-specific-sidebar-nav-item-active': 'rgba(47,198,240,.16)',
    '--dsw-specific-sidebar-nav-item-active-accent': '#2fc6f0',
    '--dsw-specific-sidebar-nav-item-hover': 'rgba(112,198,232,.10)',
    '--dsw-specific-menu': 'rgba(9,15,22,.97)',
    '--dsw-specific-menu-group-header-fill': 'rgba(14,22,32,.98)',
    '--dsw-specific-selector': 'rgba(12,20,30,.97)',
    '--dsw-specific-bubble': 'rgba(21,32,45,.88)',
    '--dsw-specific-bubble-highlight': 'rgba(47,198,240,.18)',
    '--dsw-specific-input-major': rgba(9, 15, 22, up(0.08)),
    '--dsw-specific-login-input': rgba(9, 15, 22, up(0.10)),
    '--dsw-specific-tip': 'rgba(12,20,30,.92)',

    // ── 圆角：罗德岛是硬朗直角，把 DSH 偏大的圆角压到近乎方 ──
    '--dsw-radius-sm': '2px',
    '--dsw-radius-md': '3px',
    '--dsw-radius-lg': '4px',
  }
}

/**
 * 生成整套样式表。
 *
 * 全部视觉都放在这里，而不是拆成「host 一半 + client 一半」：CSS 只有一份来源，
 * 就不存在两处规则打架、以谁为准的问题。客户端半只负责设置 `data-rhodes` 属性、
 * 挂装饰层和设置页。
 *
 * @param config - 有效配置。
 * @param image - {@link resolveImage} 的结果。
 * @returns 注入 head 的 CSS 文本。
 */
export function buildThemeCss(config, image) {
  if (config.enabled !== true) return '/* dsh-rhodes-island: disabled */'

  const layers = []

  if (config.theme === true) {
    // 两条选择器缺一不可：前者压 `body{...}`，后者压 `body[data-ds-dark-theme]{...}`。
    // 少了后者，用户在深色外观下拿到的就是 DSH 原调色板 —— 那是最常见的默认值。
    const declarations = Object.entries(palette(config))
      .map(([token, value]) => `${token}:${value}!important`)
      .join(';')
    layers.push(`
html[data-rhodes="on"] body,html[data-rhodes="on"] body[data-ds-dark-theme]{${declarations}}`)
  }

  // 背景层：body 的两个伪元素分别承担「图」和「压暗」，`#root` 抬到它们之上。
  //
  // 为什么不把图直接设在 body 的 background 上：body 上的
  // `background-color:var(--dsw-alias-bg-base)` 会连图一起表现在同一层，
  // 而各面板又各自有底色。只有把图放到独立的一层、再让面板半透明，图才真的看得见。
  if (config.background === true && image.configured === true) {
    const blur = config.blur > 0 ? `filter:blur(${config.blur}px);transform:scale(1.09);` : ''
    layers.push(`
html[data-rhodes="on"] body::before{
  content:"";position:fixed;inset:0;z-index:0;pointer-events:none;
  background-image:url("${IMAGE_ROUTE}");
  background-size:cover;background-position:center center;background-repeat:no-repeat;
  ${blur}
}`)
  }

  if (config.background === true || config.vignette === true) {
    const s = config.scrim
    const f = (n) => Number(n.toFixed(3))
    const vignette = config.vignette === true
      ? 'radial-gradient(125% 95% at 50% 0%,rgba(6,10,15,.10),rgba(4,8,12,.74) 72%),'
      : ''
    layers.push(`
html[data-rhodes="on"] body::after{
  content:"";position:fixed;inset:0;z-index:0;pointer-events:none;
  background:${vignette}linear-gradient(180deg,rgba(4,8,12,${f(s)}),rgba(3,6,10,${f(Math.min(0.94, s + 0.16))})});
}`)
  }

  // `#root` 抬层 + 透明化：它自己的背景色会盖住 body 的伪元素，必须抹掉。
  layers.push(`
html[data-rhodes="on"] body{background-color:#060a0f!important}
html[data-rhodes="on"] #root{position:relative;z-index:1;background:transparent!important}`)

  // 装饰层。
  //
  // 这些元素由浏览器半无条件渲染成固定 DOM，**是否可见完全由这里决定**：
  // 样式表里没有对应规则时，客户端注入的兜底 `.dsh-ri-*{display:none}`
  // 生效，元素不可见；这里的规则特异性更高（html[data-rhodes] 前缀）
  // 并且显式写 display，才会显示出来。所以配置开关不需要客户端读一次配置，
  // 也就没有「先渲染再纠正」的闪烁。
  const decor = []
  if (config.grid === true) {
    decor.push(`
html[data-rhodes="on"] .dsh-ri-grid{display:block;position:fixed;inset:0;pointer-events:none;z-index:2;
  background-image:linear-gradient(rgba(112,198,232,.055) 1px,transparent 1px),linear-gradient(90deg,rgba(112,198,232,.055) 1px,transparent 1px);
  background-size:44px 44px,44px 44px;
  -webkit-mask-image:radial-gradient(115% 85% at 50% 40%,#000 25%,transparent 88%);
  mask-image:radial-gradient(115% 85% at 50% 40%,#000 25%,transparent 88%)}`)
  }
  if (config.scanlines === true) {
    decor.push(`
html[data-rhodes="on"] .dsh-ri-scan{display:block;position:fixed;inset:0;pointer-events:none;opacity:.45;z-index:2;
  background:repeating-linear-gradient(180deg,rgba(112,198,232,.05) 0 1px,transparent 1px 3px)}`)
  }
  if (config.corners === true) {
    decor.push(`
html[data-rhodes="on"] .dsh-ri-corner{display:block;position:fixed;width:46px;height:46px;pointer-events:none;
  border:0 solid rgba(112,198,232,.55);z-index:2}
html[data-rhodes="on"] .dsh-ri-c-tl{top:9px;left:9px;border-top-width:2px;border-left-width:2px}
html[data-rhodes="on"] .dsh-ri-c-tr{top:9px;right:9px;border-top-width:2px;border-right-width:2px}
html[data-rhodes="on"] .dsh-ri-c-bl{bottom:9px;left:9px;border-bottom-width:2px;border-left-width:2px}
html[data-rhodes="on"] .dsh-ri-c-br{bottom:9px;right:9px;border-bottom-width:2px;border-right-width:2px}
html[data-rhodes="on"] .dsh-ri-rail{display:block;position:fixed;pointer-events:none;height:1px;z-index:2;
  background:linear-gradient(90deg,rgba(47,198,240,.72),rgba(47,198,240,0))}
html[data-rhodes="on"] .dsh-ri-rail-top{top:9px;left:60px;right:60px}
html[data-rhodes="on"] .dsh-ri-rail-bottom{bottom:9px;left:60px;right:60px;
  background:linear-gradient(270deg,rgba(47,198,240,.72),rgba(47,198,240,0))}
html[data-rhodes="on"] .dsh-ri-tick{display:block;position:fixed;pointer-events:none;width:1px;height:7px;z-index:2;
  background:rgba(112,198,232,.35)}
html[data-rhodes="on"] .dsh-ri-tick-t{top:9px}
html[data-rhodes="on"] .dsh-ri-tick-b{bottom:9px}
html[data-rhodes="on"] .dsh-ri-stamp{display:flex;position:fixed;right:22px;bottom:20px;pointer-events:none;
  flex-direction:column;align-items:flex-end;gap:2px;z-index:2}
html[data-rhodes="on"] .dsh-ri-stamp-main{font:700 10px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  letter-spacing:.30em;color:rgba(112,198,232,.42)}
html[data-rhodes="on"] .dsh-ri-stamp-sub{font:500 8px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  letter-spacing:.20em;color:rgba(112,198,232,.28)}`)
  }
  if (decor.length > 0) layers.push(decor.join('\n'))

  // 品牌角标：替换侧边栏顶部那一行。
  if (config.brand === true) {
    layers.push(`
html[data-rhodes="on"] .dsh-ri-brand{display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden}
html[data-rhodes="on"] .dsh-ri-brand svg{flex:0 0 auto;display:block}
html[data-rhodes="on"] .dsh-ri-brand-text{display:flex;flex-direction:column;line-height:1.05;min-width:0;overflow:hidden}
html[data-rhodes="on"] .dsh-ri-brand-name{font:700 11px/1.1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  letter-spacing:.16em;color:#e8f2f8;white-space:nowrap}
html[data-rhodes="on"] .dsh-ri-brand-sub{font:500 8px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  letter-spacing:.22em;color:rgba(47,198,240,.85);white-space:nowrap}`)
  }

  // 少数真正通用的元素样式。刻意只碰语义标签与全局选择器，不去猜内部类名 ——
  // 类名一变规则就静默失效，而标签选择器不会。
  layers.push(`
html[data-rhodes="on"] ::selection{background:rgba(47,198,240,.32);color:#f2f9fd}
html[data-rhodes="on"] textarea,html[data-rhodes="on"] input{caret-color:#2fc6f0}
html[data-rhodes="on"] ::-webkit-scrollbar{width:10px;height:10px}
html[data-rhodes="on"] ::-webkit-scrollbar-track{background:transparent}
html[data-rhodes="on"] ::-webkit-scrollbar-thumb{background:linear-gradient(180deg,rgba(47,198,240,.5),rgba(47,198,240,.22));
  border:2px solid transparent;background-clip:content-box;border-radius:0}
html[data-rhodes="on"] ::-webkit-scrollbar-thumb:hover{background:linear-gradient(180deg,rgba(47,198,240,.8),rgba(47,198,240,.42));
  background-clip:content-box}
html[data-rhodes="on"] hr{border-color:rgba(112,198,232,.20)!important}`)

  return `/* dsh-rhodes-island */\n${layers.join('\n')}`
}

/** 共享的 404 响应体。 */
function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end('not found')
}

/** @returns DSH home 里本插件的状态文件路径。 */
function stateFile(dshHome) {
  return join(dshHome, STATE_DIRNAME, 'config.json')
}

/**
 * 读设置页写下的状态。
 *
 * 文件缺失或损坏一律当 `{}`：状态文件坏掉时插件仍须能启动，
 * 设置页会显示空字段让用户改回来。
 * @param dshHome - DSH home 绝对路径。
 * @returns 存下来的对象，或空对象。
 */
function readState(dshHome) {
  const file = stateFile(dshHome)
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * 原子地整体替换状态文件，避免写到一半崩溃留下一个让下次启动读不动的半截文件。
 * @param dshHome - DSH home 绝对路径。
 * @param next - 要写入的完整状态。
 */
function writeState(dshHome, next) {
  const dir = join(dshHome, STATE_DIRNAME)
  mkdirSync(dir, { recursive: true })
  const file = stateFile(dshHome)
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  renameSync(temporary, file)
}

/**
 * 读一个带上限的 JSON 请求体。
 * @param req - HTTP 请求。
 * @param limit - 接受的最大字节数。
 * @returns 解析结果，缺失/超限/非法 JSON 时为 `undefined`。
 */
function readJsonBody(req, limit) {
  return new Promise((resolveBody) => {
    const chunks = []
    let size = 0
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolveBody(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        finish(undefined)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(undefined)
      }
    })
    req.on('error', () => finish(undefined))
  })
}

/**
 * 把一张图片流出去，支持条件请求。
 * @param req - HTTP 请求。
 * @param res - HTTP 响应。
 * @param image - {@link resolveImage} 的结果。
 */
function serveImage(req, res, image) {
  const headers = {
    'Content-Type': image.mime,
    // 背景图不常变，但用户可能原地替换同名文件，所以走 ETag 校验而不是强缓存。
    'Cache-Control': 'no-cache',
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    ETag: `"ri-${image.mtimeMs.toString(36)}-${image.bytes.toString(36)}"`,
  }
  if (req.headers['if-none-match'] === headers.ETag) {
    res.writeHead(304, headers)
    res.end()
    return
  }
  res.writeHead(200, { ...headers, 'Content-Length': String(image.bytes) })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(image.path)
  stream.on('error', () => {
    try {
      res.destroy()
    } catch { /* 套接字可能已经没了 */ }
  })
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

/**
 * 挂载罗德岛主题。
 *
 * 路由表与状态文件是唯一的写入点；每个路由注册都随插件 fiber 一起销毁，
 * 所以 HMR 重载或换 profile 不会留下孤儿路由。
 *
 * @param ctx - 插件上下文。
 * @param rawConfig - YAML 行里的 `config`。
 */
export function apply(ctx, rawConfig) {
  const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const patchConfig = normalizeConfig(rawConfig)

  /**
   * 有效设置：patch 行打底，设置页的文件盖在上面。
   *
   * 每次请求现读而不是挂载时缓存，这样设置页改完、刷新页面就生效，不必重启 DSH。
   * @returns 合并并规范化后的配置。
   */
  const settings = () => {
    const stored = readState(dshHome)
    const merged = { ...patchConfig }
    for (const [key, value] of Object.entries(stored)) {
      if (key in DEFAULTS) merged[key] = value
    }
    return normalizeConfig(merged)
  }

  // 首屏注入。
  //
  // 必须同步注册，不能 await 之后再做：注入行的表在宿主启动时就被收集，
  // 收集之后再注册的 handler 永远不会被调用。所以它是第一条语句。
  ctx.on('webserver/index-inject', (table) => {
    try {
      if (!Array.isArray(table)) return
      const config = settings()
      if (config.enabled !== true) return
      const image = config.background === true ? resolveImage(config.image, dshHome) : { configured: false }
      const already = table.some((row) => row && row.kind === 'style' && typeof row.text === 'string' && row.text.includes('dsh-rhodes-island'))
      if (already) return

      // 属性必须从第一帧就挂上：样式表里的规则几乎全部以 `html[data-rhodes="on"]` 起头，
      // 它由下面这段内联脚本在 head 里同步设置，先于任何绘制。
      //
      // 用属性而不是「把规则写成无条件」，是为了给总开关留一条退路：
      // 关掉时只要不设属性，界面干干净净回到 DSH 原样，没有一堆 !important 残留。
      table.push({
        kind: 'script',
        placement: 'head',
        text: '/* dsh-rhodes-island-boot */try{document.documentElement.setAttribute("data-rhodes","on")}catch(e){}',
      })
      table.push({ kind: 'style', text: buildThemeCss(config, image) })
    } catch { /* 设置读崩了也不能影响 index 渲染 */ }
  })

  ctx.inject(['webServer'], (scoped) => {
    /** 信任围栏需要请求本身，所以每个 handler 按请求判断。 */
    const guard = (req, res) => {
      let connection
      try {
        connection = scoped.get('connection')
      } catch {
        connection = undefined
      }
      if (connection === undefined || typeof connection.requestRejection !== 'function') return false
      const rejection = connection.requestRejection(req)
      if (rejection === undefined) return false
      res.writeHead(rejection)
      res.end()
      return true
    }

    // 设置页读的有效配置。
    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: CONFIG_ROUTE,
      handler: (req, res) => {
        if (guard(req, res)) return
        const config = settings()
        const image = config.background === true ? resolveImage(config.image, dshHome) : { configured: false }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({
          version: 1,
          settings: config,
          image: {
            name: image.name ?? null,
            extension: image.extension ?? null,
            bytes: image.bytes ?? null,
            source: image.source ?? null,
          },
          problem: image.problem ?? null,
          /**
           * 设置页路径框里该显示什么。
           *
           * 从没选过的安装仍然在用内置图，所以框里预填内置图路径 —— 页面显示的是
           * 真正在用的那张，而不是一个和事实矛盾的空框。
           */
          effectiveImage: image.configured === true ? (image.source === 'bundled' ? BUNDLED_IMAGE : config.image) : '',
          chosen: image.source === 'chosen' || image.source === 'cleared',
        }))
      },
    }))

    // 设置页是唯一的写入方。
    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: SAVE_ROUTE,
      handler: async (req, res) => {
        if (guard(req, res)) return
        if (req.method !== 'POST') {
          res.writeHead(405, { Allow: 'POST' })
          res.end()
          return
        }
        const body = await readJsonBody(req, 32 * 1024)
        if (body === undefined || body === null || typeof body !== 'object') {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: 'invalid-body' }))
          return
        }
        // 只接受已知字段，落盘前先过一遍 normalizeConfig：设置页与服务端用同一套
        // 强制转换，所以存进去的一定是能直接生效的值；DEFAULTS 打底则保证
        // 「服务端算出来的有效值」和「前端以为的值」在字段缺失时也一致。
        const incoming = {}
        for (const key of Object.keys(DEFAULTS)) {
          if (key in body) incoming[key] = body[key]
        }
        const next = { ...readState(dshHome), ...normalizeConfig({ ...DEFAULTS, ...incoming }) }
        try {
          writeState(dshHome, next)
        } catch (error) {
          ctx.logger.warn(`dsh-rhodes-island: 状态文件写入失败（${error.code ?? error.message}）`)
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: 'write-failed' }))
          return
        }
        const config = settings()
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ ok: true, version: 1, settings: config }))
      },
    }))

    // 背景图字节。
    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: IMAGE_ROUTE,
      handler: (req, res) => {
        if (guard(req, res)) return
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { Allow: 'GET, HEAD' })
          res.end()
          return
        }
        const config = settings()
        if (config.enabled !== true || config.background !== true) {
          notFound(res)
          return
        }
        const image = resolveImage(config.image, dshHome)
        if (image.configured !== true || image.problem !== undefined) {
          notFound(res)
          return
        }
        serveImage(req, res, image)
      },
    }))
  })
}
