# dsh-rhodes-island

[English](README.md) | 中文

把一张自定义图片铺成整个 DSH 界面的背景，并按《明日方舟》**罗德岛**的视觉语言重做配色与质感：近黑蓝底、青蓝强调、细线描边、直角面板，外加一层 HUD 装饰（网格、扫描线、四角标记、右下角水印）。

零运行时依赖、无需构建、装完即用。

## 效果

| 部位 | 处理 |
| --- | --- |
| 背景 | 图片 `cover` 铺满，独立成层压在界面之下；可调模糊与暗化 |
| 配色 | 覆盖 DSH 的 112 个 `--dsw-alias-*` / `--dsw-specific-*` token |
| 面板 | 半透明，让背景透出来；不透明度可调 |
| 圆角 | 从 8–12px 压到 2–4px，换成罗德岛那种硬朗直角 |
| 装饰 | 网格、扫描线、四角标记、上下边线刻度、`RHODES ISLAND` 水印 |
| 角标 | 侧边栏品牌标记换成罗德岛徽章（原创几何标记，非商标复制） |
| 设置 | 设置页新增「罗德岛主题」一节，全部项可调，保存后自动刷新 |

## 安装

```bash
# 从本地目录（开发）
dsh plugin --profile desktop add /path/to/dsh-rhodes-island

# 从 tarball
dsh plugin --profile desktop add ./dsh-rhodes-island-1.0.0.tgz

# 从 GitHub
dsh plugin --profile desktop add github:chiyuhan59-debug/dsh-rhodes-island
```

装完**重启 DSH**（Host 半要在启动时注册路由与首屏注入）。

## 使用

打开 **设置 → 罗德岛主题**。

所有改动都写进 `$DSH_HOME/dsh-rhodes-island/config.json`，刷新页面后生效 —— 页面里的「保存并刷新」会替你做这一步。

想彻底关掉：把「总开关」关掉，界面立刻回到 DSH 原样（注入的样式表整个撤掉，不留 `!important` 残留）。

## 配置

也可以在 profile 的 `cordis.patch.yml` 里写死默认值（设置页的值优先）：

```yaml
- insert:
    - id: dsh-rhodes-island
      name: dsh-rhodes-island
      config:
        scrim: 0.6        # 背景暗化 0..0.9
        blur: 8           # 背景模糊 px 0..40
        panelAlpha: 0.9   # 面板不透明度 0.3..1
        grid: true        # 细网格
        scanlines: true   # 扫描线
        corners: true     # 四角标记 + 水印
        brand: true       # 侧边栏罗德岛徽章
        vignette: true    # 边缘暗角
        theme: true       # 罗德岛配色 token
        background: true  # 显示背景图
        image: ~          # 自定义图片路径；空 = 用包内内置图
        enabled: true     # 总开关
```

调参建议：背景图亮部多就调高 `scrim`；觉得文字糊就调高 `panelAlpha`；想让图更「散」就把 `blur` 提到 6–12。

## 背景图

包内自带一张 `assets/background.png`（安装时随包提供）。换图有两种办法：

- 设置页里填绝对路径，或 `~/pictures/wall.png` 这种写法；
- 直接把 `assets/background.png` 换掉（改包，升级会丢）。

支持 png / jpg / webp / avif / gif / bmp / svg，单张上限 64 MiB。

清空路径 = 明确不用背景图，此时**内置图不会替补**（否则「清空」是假的）；想回到内置图就点「改用内置图」。

## 实现要点

三个不那么显然的决定，写在这里免得后来者踩回去：

**1. 配色为什么走注入样式表，而不是 `theme.overrideTokens`。**
override 层要等 theme 服务就绪、插件模块加载完才存在，而注入的样式表从第一帧就在。用 override 的话，每次打开都会看到「先原色、后罗德岛」的跳变。

**2. token 覆盖为什么写在 `body` 上而不是 `:root`。**
DSH 的别名层实际定义在 `body{--dsw-alias-*}` 和 `body[data-ds-dark-theme]{--dsw-alias-*}` 上（见 `@deepseek-ai/dsh-client-ui-theme` 的 base / design-platform 样式）。CSS 自定义属性按「就近定义」取值，写在 `html` 上的值会被 `body` 上的定义整个盖掉 —— 一个 token 都不会生效。所以选择器必须落到 `body`，并用 `html[data-rhodes="on"] body[data-ds-dark-theme]`（特异性 0,2,2）压过内置调色板。

**3. 装饰层为什么无条件渲染。**
装饰元素的**可见性完全由 Host 的样式表决定**：样式表里没有对应规则时，客户端注入的兜底 `.dsh-ri-*{display:none}` 生效；Host 注入的 `html[data-rhodes="on"] .dsh-ri-*` 特异性更高（0,2,1 > 0,1,0）并显式写 `display`，才会显示。这样开关不需要客户端读配置，也就没有「先按默认渲染、再纠正」的一帧闪烁。

另外装饰层是 portal 到 `<body>` 的，并且显式写在 `z-index:2`。层叠顺序是刻意排好的：

| 层 | 选择器 | z-index |
| --- | --- | --- |
| 背景图 | `body::before` | 0 |
| 暗化 / 暗角 | `body::after` | 0 |
| 应用界面 | `#root` | 1 |
| 装饰、角标、水印 | portaled to `<body>` | 2 |

两个细节都不能省：`position:fixed` 但 `z-index:auto` 的元素处在根层叠上下文的 level 0，会被任何正 z-index 的元素盖住，所以装饰层必须写数字；而本插件给 `#root` 设了 `z-index:1`，它就成了一个层叠上下文，装饰层如果留在 `#root` 里面，它的 z-index 会被关在那个上下文内，永远盖不到框架层。

## 兼容性

- DSH 客户端插件（`dsh.client.platform = "web"`），Host 半零依赖，Node ≥ 20。
- 建议把「外观」保持为**深色**：这套配色本身就是深色方案，浅色模式下可能有少量组件对比不足。

## 许可

MIT。内置背景图由使用者提供，版权归其原作者；仓库内不含该图时请自行放入 `assets/background.png`。
