/**
 * dsh-rhodes-island — browser half.
 *
 * 手写的 DSH 客户端模块：执行这个文件只做一件事 —— 注册一个惰性工厂
 * （`window.__ModuleLoader__.load`）。每个模块体的副作用都待在工厂闭包里，
 * 等 materialize 时才跑。不经过任何打包器，所以这个包不需要构建脚本就能安装。
 *
 * 三处注册：
 *   - `shell.overlay`  —— 装饰层（网格、扫描线、四角标记、水印）。无条件注册；
 *     它到底可不可见由 Host 注入的样式表决定，见下面 FALLBACK 的说明。
 *   - `sidebar.brand.mark` —— 罗德岛徽章。它会顶掉 DSH 自己的品牌标记，
 *     所以先同步问一次 Host 的配置再决定要不要注册。
 *   - `settings.section` —— 设置页。
 *
 * Host 端点（绝对路径，浏览器和 Electron 下都是同一串）：
 *   GET  /dsh-rhodes-island/config.json   有效配置 + 背景图描述
 *   POST /dsh-rhodes-island/config        保存配置
 *   GET  /dsh-rhodes-island/background    背景图字节
 *
 * @module dsh-rhodes-island/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-rhodes-island',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')

    /** 简写，省掉满屏的 React.createElement。 */
    const h = React.createElement

    const BASE = '/dsh-rhodes-island'
    const CONFIG_URL = `${BASE}/config.json`
    const SAVE_URL = `${BASE}/config`
    const OVERLAY_SLOT = 'shell.overlay'
    const BRAND_SLOT = 'sidebar.brand.mark'
    const SECTION_SLOT = 'settings.section'
    const ROW_ID = 'dsh-rhodes-island'

    /**
     * 装饰层的兜底隐藏。
     *
     * 装饰元素是固定 DOM、永远渲染，但**默认不可见**：只有 Host 在样式表里
     * 为某个 `html[data-rhodes="on"] .dsh-ri-*` 写了规则，对应元素才会显示。
     *
     * 这条兜底因此是布局安全的关键 —— 没有它，Host 关掉插件时这些 div 会以
     * 普通块级元素的身分参与布局，把界面撑出空白。选择器的特异性
     * （`.dsh-ri-grid` = 0,1,0）低于 Host 的 `html[data-rhodes="on"] .dsh-ri-grid`
     * （0,2,1），所以 Host 一注入规则就压过它，不需要二者互相通信。
     */
    const FALLBACK_CSS = '.dsh-ri-grid,.dsh-ri-scan,.dsh-ri-corner,.dsh-ri-rail,.dsh-ri-tick,.dsh-ri-stamp{display:none}'

    /** UI 文案。主题是给人看的，所以跟随系统语言。 */
    const TEXT = {
      zh: {
        tab: '罗德岛主题',
        title: '罗德岛主题',
        intro: '把一张图片铺成整个界面的背景，并按《明日方舟》罗德岛的视觉语言重做配色：近黑蓝底、青蓝强调、细线描边、直角面板，外加一层 HUD 装饰。全部视觉都由一个开关控制，关掉即回到 DSH 原样。',
        hintDark: '这套配色本身就是深色方案，建议把「外观」保持为深色，浅色模式下可能有少量组件不易看清。',
        master: '总开关',
        masterHint: '关掉后立即恢复 DSH 原样',
        background: '背景图',
        backgroundHint: '关掉只留配色，不要图片',
        imagePath: '背景图路径',
        imagePlaceholder: '例如 D:\\pictures\\wall.png，或 ~/pictures/wall.png',
        useBundled: '改用内置图',
        blur: '背景模糊',
        scrim: '背景暗化',
        scrimHint: '越大背景越暗，界面文字越清楚',
        panelAlpha: '面板不透明度',
        panelAlphaHint: '越小背景越透，看得见图但文字对比下降',
        theme: '罗德岛配色',
        themeHint: '覆盖 DSH 的配色 token',
        decor: '装饰层',
        grid: '细网格',
        scanlines: '扫描线',
        corners: '四角标记',
        cornersHint: '含边线、刻度与右下角水印',
        brand: '侧边栏品牌角标',
        brandHint: '会把 DSH 原本的品牌标记换成罗德岛徽章',
        vignette: '边缘暗角',
        save: '保存并刷新',
        saving: '保存中…',
        reset: '恢复默认',
        saved: '已保存，正在刷新…',
        loading: '读取配置…',
        loadFailed: '读取配置失败',
        current: '当前背景',
        bundled: '内置图',
        custom: '自定义图',
        none: '未使用背景图',
        problem: {
          'missing-file': '找不到这个文件，已退回不使用背景图。',
          'unreadable-file': '这个文件读不出来。',
          'not-a-file': '这个路径不是一个文件。',
          'unsupported-format': '不支持这个图片格式（可用 png / jpg / webp / avif / gif / bmp / svg）。',
          'file-too-large': '图片超过 64 MiB 上限。',
          'load-failed': '插件配置读取失败。',
        },
      },
      en: {
        tab: 'Rhodes Island',
        title: 'Rhodes Island theme',
        intro: 'Paints a custom image across the whole interface and restyles the palette in the visual language of Arknights\' Rhodes Island: near-black blue base, cyan accent, hairline borders, square panels, plus an HUD decoration layer. One switch controls all of it; turning it off restores DSH exactly.',
        hintDark: 'This palette is a dark scheme. Keeping Appearance on dark is recommended — a few components may read poorly in light mode.',
        master: 'Enable',
        masterHint: 'Turning it off restores DSH immediately',
        background: 'Background image',
        backgroundHint: 'Off keeps the palette without the image',
        imagePath: 'Image path',
        imagePlaceholder: 'e.g. D:\\pictures\\wall.png, or ~/pictures/wall.png',
        useBundled: 'Use bundled image',
        blur: 'Background blur',
        scrim: 'Background scrim',
        scrimHint: 'Higher dims the image and sharpens text contrast',
        panelAlpha: 'Panel opacity',
        panelAlphaHint: 'Lower shows more image, at the cost of contrast',
        theme: 'Rhodes Island palette',
        themeHint: 'Overrides the DSH color tokens',
        decor: 'Decoration layer',
        grid: 'Grid',
        scanlines: 'Scanlines',
        corners: 'Corner marks',
        cornersHint: 'Includes rails, ticks and the bottom-right stamp',
        brand: 'Sidebar brand mark',
        brandHint: 'Replaces the DSH brand mark with the Rhodes Island emblem',
        vignette: 'Edge vignette',
        save: 'Save and reload',
        saving: 'Saving…',
        reset: 'Restore defaults',
        saved: 'Saved, reloading…',
        loading: 'Reading configuration…',
        loadFailed: 'Could not read the configuration',
        current: 'Current image',
        bundled: 'bundled image',
        custom: 'custom image',
        none: 'no background image',
        problem: {
          'missing-file': 'That file was not found; the background is disabled.',
          'unreadable-file': 'That file could not be read.',
          'not-a-file': 'That path is not a file.',
          'unsupported-format': 'Unsupported image format (png / jpg / webp / avif / gif / bmp / svg).',
          'file-too-large': 'The image exceeds the 64 MiB limit.',
          'load-failed': 'The plugin configuration could not be read.',
        },
      },
    }

    /** @returns 当前语言的文案表。 */
    function strings() {
      const lang = String((typeof navigator !== 'undefined' && navigator.language) || 'en').toLowerCase()
      return lang.startsWith('zh') ? TEXT.zh : TEXT.en
    }

    /**
     * 同步读一次 Host 的配置。
     *
     * `apply` 必须在当前任务里决定要不要注册品牌 slot —— 而品牌 slot 是
     * single，注册即替换。用 `await` 会把决定推迟到应用已经画好之后，用户就会
     * 看到品牌标记先出现再被换掉。同步 XHR 是唯一能把决定留在同一个任务里的办法；
     * 它打的是本机回环上的一个小 JSON，开销可以忽略，而且每页只跑一次。
     *
     * 请求失败按「不注册」处理：什么也不做是安全的，报错交给设置页。
     * @returns 解析后的载荷，或失败时的空对象。
     */
    function payloadSync() {
      try {
        const request = new XMLHttpRequest()
        request.open('GET', CONFIG_URL, false)
        request.send(null)
        if (request.status !== 200) return {}
        return JSON.parse(request.responseText)
      } catch {
        return {}
      }
    }

    /** 把兜底样式插进 head，只插一次。 */
    function injectFallback() {
      if (typeof document === 'undefined' || document.head === null) return
      if (document.getElementById('dsh-rhodes-island-fallback') !== null) return
      const style = document.createElement('style')
      style.id = 'dsh-rhodes-island-fallback'
      style.textContent = FALLBACK_CSS
      document.head.appendChild(style)
    }

    /**
     * 把节点挂到 `<body>` 下。
     *
     * 一个 slot 的出口包一层 `display: contents`，本身不产生盒子，但它**不会**
     * 移除 slot 的祖先。任何创建了层叠上下文的祖先（`transform`、`filter`、
     * `contain`、`isolation`……）都会把后代的 `z-index` 关在里面；而本插件的
     * `#root` 规则正好给 `#root` 设了 `z-index:1`，它就是一个层叠上下文。
     * 装饰层需要盖在整个界面之上，所以只能挂到 body，让它的 z-index 落在根上下文里。
     *
     * @param node - 要放置的元素。
     * @returns portal，或在还没有 body 时原样返回。
     */
    function topLayer(node) {
      if (typeof document === 'undefined' || document.body === null) return node
      return createPortal(node, document.body)
    }

    /**
     * 罗德岛徽章。
     *
     * 原创的几何标记（菱形外框 + 内环 + 十字），取罗德岛「医疗 / 方舟」的意象，
     * 刻意不是任何一个真实商标的复制。
     * @returns SVG 元素。
     */
    function emblem(size) {
      return h('svg', { width: size, height: size, viewBox: '0 0 32 32', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M16 1.6 L30.4 16 L16 30.4 L1.6 16 Z', fill: 'none', stroke: '#2fc6f0', strokeWidth: 1.7 }),
        h('path', { d: 'M16 8.4 L23.6 16 L16 23.6 L8.4 16 Z', fill: 'rgba(47,198,240,.14)', stroke: 'rgba(47,198,240,.55)', strokeWidth: 1 }),
        h('path', { d: 'M16 6.6 V25.4', stroke: '#e8f2f8', strokeWidth: 1.5, strokeLinecap: 'square' }),
        h('path', { d: 'M10.4 16 H21.6', stroke: '#e8f2f8', strokeWidth: 1.5, strokeLinecap: 'square' }),
      )
    }

    /**
     * 装饰层。
     *
     * 无条件渲染全部元素 —— 哪个可见由 Host 的样式表决定。这样配置开关生效不需要
     * 客户端读配置，也就不存在「先按默认渲染、再纠正」的一帧闪烁。
     * @returns 挂到 body 的 portal。
     */
    function Decorations() {
      const node = h(React.Fragment, null,
        h('div', { key: 'grid', className: 'dsh-ri-grid' }),
        h('div', { key: 'scan', className: 'dsh-ri-scan' }),
        h('div', { key: 'c1', className: 'dsh-ri-corner dsh-ri-c-tl' }),
        h('div', { key: 'c2', className: 'dsh-ri-corner dsh-ri-c-tr' }),
        h('div', { key: 'c3', className: 'dsh-ri-corner dsh-ri-c-bl' }),
        h('div', { key: 'c4', className: 'dsh-ri-corner dsh-ri-c-br' }),
        h('div', { key: 'r1', className: 'dsh-ri-rail dsh-ri-rail-top' }),
        h('div', { key: 'r2', className: 'dsh-ri-rail dsh-ri-rail-bottom' }),
        h('div', { key: 't1', className: 'dsh-ri-tick dsh-ri-tick-t', style: { left: '18%' } }),
        h('div', { key: 't2', className: 'dsh-ri-tick dsh-ri-tick-t', style: { left: '50%' } }),
        h('div', { key: 't3', className: 'dsh-ri-tick dsh-ri-tick-t', style: { left: '82%' } }),
        h('div', { key: 't4', className: 'dsh-ri-tick dsh-ri-tick-b', style: { left: '18%' } }),
        h('div', { key: 't5', className: 'dsh-ri-tick dsh-ri-tick-b', style: { left: '50%' } }),
        h('div', { key: 't6', className: 'dsh-ri-tick dsh-ri-tick-b', style: { left: '82%' } }),
        h('div', { key: 'stamp', className: 'dsh-ri-stamp' },
          h('div', { key: 'a', className: 'dsh-ri-stamp-main' }, 'RHODES ISLAND'),
          h('div', { key: 'b', className: 'dsh-ri-stamp-sub' }, 'RI-01 · DEEPSEEK HARNESS'),
        ),
      )
      return topLayer(node)
    }

    /**
     * 侧边栏品牌角标。
     *
     * 只有 Host 的配置说 brand 开着时才注册 —— 这个 slot 是 single，注册就是替换。
     * 文字部分靠 CSS 的 `overflow:hidden` 在侧边栏收成窄条时自动裁掉。
     * @returns 品牌行内容。
     */
    function BrandMark() {
      return h('div', { className: 'dsh-ri-brand' },
        emblem(21),
        h('div', { className: 'dsh-ri-brand-text' },
          h('div', { key: 'n', className: 'dsh-ri-brand-name' }, 'RHODES ISLAND'),
          h('div', { key: 's', className: 'dsh-ri-brand-sub' }, 'DSH TERMINAL'),
        ),
      )
    }

    /** 设置页里一行：左标题 + 右控件。 */
    function Row({ label, hint, children }) {
      return h('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          padding: '9px 0',
          borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(112,198,232,.2))',
        },
      },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
          h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary, #e8f2f8)' } }, label),
          hint === undefined ? null : h('div', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, #6b869c)' } }, hint),
        ),
        h('div', { style: { flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: '8px' } }, children),
      )
    }

    /** 开关。 */
    function Toggle({ checked, onChange }) {
      return h('input', {
        type: 'checkbox',
        checked: checked === true,
        onChange: (event) => onChange(event.target.checked),
        style: { width: '16px', height: '16px', accentColor: '#2fc6f0', cursor: 'pointer', margin: 0 },
      })
    }

    /** 滑块 + 数值。 */
    function Slider({ value, min, max, step, onChange, format }) {
      return h(React.Fragment, null,
        h('input', {
          type: 'range',
          min, max, step,
          value,
          onChange: (event) => onChange(Number(event.target.value)),
          style: { width: '132px', accentColor: '#2fc6f0', cursor: 'pointer', margin: 0 },
        }),
        h('span', {
          style: {
            width: '52px',
            textAlign: 'right',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: '11px',
            color: 'var(--dsw-alias-label-secondary, #93aabd)',
          },
        }, format(value)),
      )
    }

    /** 小节标题。 */
    function SectionTitle({ children }) {
      return h('div', {
        style: {
          marginTop: '18px',
          marginBottom: '2px',
          fontSize: '11px',
          letterSpacing: '.18em',
          textTransform: 'uppercase',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          color: 'var(--dsw-alias-brand-primary, #2fc6f0)',
        },
      }, children)
    }

    /** @returns 人类可读的字节数。 */
    function humanBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return ''
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
      return `${(bytes / 1024 / 1024).toFixed(2)} MiB`
    }

    /**
     * 设置页。
     *
     * 保存走 Host 的 POST 路由。配色和背景都是**服务端渲染时注入**的样式表，
     * 所以改完必须刷新页面才会重新注入 —— 与其让用户自己想到这一点，
     * 不如保存成功后自动刷新一次。
     * @returns 设置页内容。
     */
    function RhodesSettings() {
      const t = strings()
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [phase, setPhase] = React.useState('loading')

      React.useEffect(() => {
        let alive = true
        fetch(CONFIG_URL, { credentials: 'same-origin', cache: 'no-store' })
          .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`http-${response.status}`))))
          .then((data) => {
            if (!alive) return
            setState(data)
            setPhase('ready')
          })
          .catch((cause) => {
            if (!alive) return
            setError(String((cause && cause.message) || cause))
            setPhase('failed')
          })
        return () => { alive = false }
      }, [])

      if (phase === 'loading') {
        return h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-secondary, #93aabd)' } }, t.loading)
      }
      if (phase === 'failed') {
        return h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-state-error-primary, #ff5d5d)' } }, `${t.loadFailed}（${error}）`)
      }

      const settings = state.settings || {}
      const image = state.image || {}
      const update = (key, value) => setState((previous) => ({ ...previous, settings: { ...previous.settings, [key]: value } }))
      const setMany = (patch) => setState((previous) => ({ ...previous, settings: { ...previous.settings, ...patch } }))

      /** 保存并刷新。 */
      const save = () => {
        setPhase('saving')
        fetch(SAVE_URL, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings),
        })
          .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`http-${response.status}`))))
          .then(() => {
            setPhase('saved')
            // 留一帧让提示可见，然后重新注入样式表。
            setTimeout(() => {
              if (typeof location !== 'undefined') location.reload()
            }, 550)
          })
          .catch((cause) => {
            setError(String((cause && cause.message) || cause))
            setPhase('failed')
          })
      }

      const problem = state.problem === null || state.problem === undefined ? null : (t.problem[state.problem] ?? state.problem)
      const sourceLabel = image.source === 'bundled' ? t.bundled : image.source === 'chosen' ? t.custom : t.none

      const rows = [
        h(SectionTitle, { key: 'sec-master' }, t.master),
        h(Row, { key: 'enabled', label: t.master, hint: t.masterHint },
          h(Toggle, { checked: settings.enabled !== false, onChange: (value) => update('enabled', value) })),

        h(SectionTitle, { key: 'sec-bg' }, t.background),
        h(Row, { key: 'bg', label: t.background, hint: t.backgroundHint },
          h(Toggle, { checked: settings.background !== false, onChange: (value) => update('background', value) })),
        h('div', { key: 'path', style: { padding: '9px 0', borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(112,198,232,.2))' } },
          h('div', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary, #e8f2f8)', marginBottom: '6px' } }, t.imagePath),
          h('div', { style: { display: 'flex', gap: '8px' } },
            h('input', {
              type: 'text',
              value: typeof settings.image === 'string' ? settings.image : '',
              placeholder: t.imagePlaceholder,
              onChange: (event) => update('image', event.target.value),
              style: {
                flex: '1 1 auto',
                minWidth: 0,
                padding: '6px 9px',
                fontSize: '12px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                color: 'var(--dsw-alias-label-primary, #e8f2f8)',
                background: 'var(--dsw-specific-input-major, rgba(9,15,22,.9))',
                border: '1px solid var(--dsw-alias-border-l2, rgba(112,198,232,.38))',
                borderRadius: '2px',
              },
            }),
            h('button', {
              type: 'button',
              onClick: () => update('image', ''),
              style: {
                padding: '6px 10px',
                fontSize: '12px',
                color: 'var(--dsw-alias-label-primary, #e8f2f8)',
                background: 'var(--dsw-alias-button-floating-fill, rgba(16,25,36,.9))',
                border: '1px solid var(--dsw-alias-border-l2, rgba(112,198,232,.38))',
                borderRadius: '2px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              },
            }, t.useBundled),
          ),
          h('div', { style: { marginTop: '5px', fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, #6b869c)' } },
            `${t.current}：${sourceLabel}${image.name ? ` · ${image.name}` : ''}${image.bytes ? ` · ${humanBytes(image.bytes)}` : ''}`),
          problem === null ? null : h('div', { style: { marginTop: '4px', fontSize: '11px', color: 'var(--dsw-alias-state-warn-primary, #f5b942)' } }, problem),
        ),
        h(Row, { key: 'blur', label: t.blur },
          h(Slider, { value: settings.blur ?? 0, min: 0, max: 40, step: 1, onChange: (value) => update('blur', value), format: (value) => `${value}px` })),
        h(Row, { key: 'scrim', label: t.scrim, hint: t.scrimHint },
          h(Slider, { value: settings.scrim ?? 0.5, min: 0, max: 0.9, step: 0.05, onChange: (value) => update('scrim', value), format: (value) => value.toFixed(2) })),
        h(Row, { key: 'alpha', label: t.panelAlpha, hint: t.panelAlphaHint },
          h(Slider, { value: settings.panelAlpha ?? 0.8, min: 0.3, max: 1, step: 0.05, onChange: (value) => update('panelAlpha', value), format: (value) => value.toFixed(2) })),

        h(SectionTitle, { key: 'sec-skin' }, t.theme),
        h(Row, { key: 'theme', label: t.theme, hint: t.themeHint },
          h(Toggle, { checked: settings.theme !== false, onChange: (value) => update('theme', value) })),
        h(Row, { key: 'vignette', label: t.vignette },
          h(Toggle, { checked: settings.vignette !== false, onChange: (value) => update('vignette', value) })),

        h(SectionTitle, { key: 'sec-decor' }, t.decor),
        h(Row, { key: 'grid', label: t.grid },
          h(Toggle, { checked: settings.grid !== false, onChange: (value) => update('grid', value) })),
        h(Row, { key: 'scan', label: t.scanlines },
          h(Toggle, { checked: settings.scanlines !== false, onChange: (value) => update('scanlines', value) })),
        h(Row, { key: 'corners', label: t.corners, hint: t.cornersHint },
          h(Toggle, { checked: settings.corners !== false, onChange: (value) => update('corners', value) })),
        h(Row, { key: 'brand', label: t.brand, hint: t.brandHint },
          h(Toggle, { checked: settings.brand !== false, onChange: (value) => update('brand', value) })),
      ]

      const footer = h('div', { key: 'footer', style: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '18px' } },
        h('button', {
          type: 'button',
          onClick: save,
          disabled: phase !== 'ready',
          style: {
            padding: '7px 16px',
            fontSize: '13px',
            fontWeight: 600,
            color: '#06121a',
            background: phase === 'ready' ? '#2fc6f0' : 'rgba(47,198,240,.4)',
            border: 'none',
            borderRadius: '2px',
            cursor: phase === 'ready' ? 'pointer' : 'default',
          },
        }, phase === 'saving' ? t.saving : phase === 'saved' ? t.saved : t.save),
        h('button', {
          type: 'button',
          onClick: () => setMany({
            enabled: true, background: true, image: undefined, blur: 0, scrim: 0.5,
            panelAlpha: 0.8, theme: true, grid: true, scanlines: true, corners: true, brand: true, vignette: true,
          }),
          style: {
            padding: '7px 14px',
            fontSize: '13px',
            color: 'var(--dsw-alias-label-primary, #e8f2f8)',
            background: 'transparent',
            border: '1px solid var(--dsw-alias-border-l2, rgba(112,198,232,.38))',
            borderRadius: '2px',
            cursor: 'pointer',
          },
        }, t.reset),
      )

      return h('div', { style: { display: 'flex', flexDirection: 'column', maxWidth: '720px' } },
        h('div', { key: 'title', style: { fontSize: '15px', fontWeight: 600, color: 'var(--dsw-alias-label-primary, #e8f2f8)', marginBottom: '6px' } }, t.title),
        h('div', { key: 'intro', style: { fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary, #93aabd)' } }, t.intro),
        h('div', { key: 'hintDark', style: { marginTop: '6px', fontSize: '12px', color: 'var(--dsw-alias-state-warn-primary, #f5b942)' } }, t.hintDark),
        ...rows,
        footer,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        injectFallback()

        // 装饰层无条件注册：可见性完全由 Host 的样式表决定，所以客户端不必先读配置，
        // 也就不会有「先按默认渲染再纠正」的闪烁。
        ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register(
          { name: OVERLAY_SLOT, id: ROW_ID, order: 800 },
          Decorations,
        ))

        // 品牌 slot 是 single，注册即替换 DSH 自己的标记，所以要先问一次配置。
        const initial = payloadSync()
        const settings = (initial && initial.settings) || {}
        if (settings.enabled !== false && settings.brand !== false) {
          ctx.slots.inject(BRAND_SLOT, () => ctx.slots.register(
            { name: BRAND_SLOT, id: ROW_ID, order: 50 },
            BrandMark,
          ))
        }

        // 设置页永远注册：它是把主题改回来、或彻底关掉的唯一入口。
        ctx.slots.inject(SECTION_SLOT, () => ctx.slots.register(
          { name: SECTION_SLOT, id: ROW_ID, order: 60, label: () => strings().tab },
          RhodesSettings,
        ))
      },
    }
  },
})
