# dsh-rhodes-island

[中文](README.zh.md) | English

A **Rhodes Island** themed UI skin for DeepSeek Harness (DSH): a custom image as the whole-app
background, plus a dark-tech-blue palette, thin-line borders, square panel corners and an HUD
decoration layer (grid, scanlines, corner marks, bottom-right watermark).

Zero runtime dependencies, no build step, install and go.

## What it does

| Area | Effect |
| --- | --- |
| Background | the image is laid over the whole window (`cover`) on its own layer under the UI; blur and scrim adjustable |
| Palette | overrides 112 of DSH's `--dsw-alias-*` / `--dsw-specific-*` tokens |
| Panels | translucent so the background shows through; panel opacity adjustable |
| Corners | 8–12 px radius squeezed to 2–4 px — the hard Rhodes Island corner |
| Decorations | grid, scanlines, four corner marks, edge ticks, `RHODES ISLAND` watermark |
| Brand | sidebar brand mark replaced by a Rhodes Island badge (original geometric mark, not a trademark copy) |
| Settings | a new "Rhodes Island theme" section in Settings — every item adjustable; saving reloads |

## Install

```bash
# from a local directory (development)
dsh plugin --profile desktop add /path/to/dsh-rhodes-island

# from a tarball
dsh plugin --profile desktop add ./dsh-rhodes-island-1.0.0.tgz

# from GitHub
dsh plugin --profile desktop add github:chiyuhan59-debug/dsh-rhodes-island
```

Restart DSH after installing (the Host half registers routes and the first-paint injection at startup).

## Usage

Open **Settings → Rhodes Island theme**.

Everything is written to `$DSH_HOME/dsh-rhodes-island/config.json` and takes effect on page reload —
the "Save and reload" button in the page does that for you.

To turn the whole thing off: flip the master switch. The UI returns to stock DSH immediately
(the injected stylesheet is removed entirely, no `!important` residue).

## Configuration

You can also bake defaults into the profile's `cordis.patch.yml` (values from the settings page win):

```yaml
- insert:
    - id: dsh-rhodes-island
      name: dsh-rhodes-island
      config:
        scrim: 0.6        # background darkening 0..0.9
        blur: 8           # background blur px 0..40
        panelAlpha: 0.9   # panel opacity 0.3..1
        grid: true        # fine grid
        scanlines: true   # scanlines
        corners: true     # corner marks + watermark
        brand: true       # sidebar Rhodes Island badge
        vignette: true    # edge vignette
        theme: true       # Rhodes Island palette tokens
        background: true  # show the background image
        image: ~          # custom image path; empty = use the bundled one
        enabled: true     # master switch
```

Tuning tips: bright image → raise `scrim`; text hard to read → raise `panelAlpha`; want the image
softer → raise `blur` to 6–12.

## Background image

Two ways to change it:

- enter an absolute path in Settings, or something like `~/pictures/wall.png`;
- or replace `assets/background.png` itself (modifying the package; upgrades will lose it).

Supported: png / jpg / webp / avif / gif / bmp / svg, up to 64 MiB each.

Clearing the path means "explicitly no background image" — the bundled image will **not** be used as a
fallback (otherwise "clear" would be a lie). To go back to the bundled image click "Use bundled image".

> This repository does **not** ship a background image (see License). Put your own at
> `assets/background.png`, or point Settings at a local file.

## Design notes

Three non-obvious decisions, written down so nobody walks back into them:

**1. Why the palette is an injected stylesheet, not `theme.overrideTokens`.**
The override layer exists only after the theme service is ready and the plugin module has loaded;
an injected stylesheet is there from the first frame. With overrides you'd see the stock colours for
a moment then the Rhodes palette — a flash on every load.

**2. Why token overrides sit on `body` and not on `:root`.**
DSH's alias layer is actually defined on `body{--dsw-alias-*}` and
`body[data-ds-dark-theme]{--dsw-alias-*}` (see `@deepseek-ai/dsh-client-ui-theme` base /
design-platform styles). CSS custom properties resolve by "nearest definition", so values set on
`html` are entirely overridden by the ones on `body` — not a single token would take effect.
The selector therefore has to land on `body`, and use
`html[data-rhodes="on"] body[data-ds-dark-theme]` (specificity 0,2,2) to beat the built-in palette.

**3. Why the decoration layer renders unconditionally.**
Its visibility is decided purely by the Host stylesheet: without a matching rule the client's
fallback `.dsh-ri-*{display:none}` applies; the Host's `html[data-rhodes="on"] .dsh-ri-*` has higher
specificity (0,2,1 > 0,1,0) and sets `display` explicitly, so it shows. That way the switch needs no
config read on the client, and there is no one-frame flash of "render by default, then correct".

The decoration layer is portalled to `<body>` and explicitly at `z-index:2`. The stacking order is
deliberate:

| Layer | Selector | z-index |
| --- | --- | --- |
| Background image | `body::before` | 0 |
| Scrim / vignette | `body::after` | 0 |
| App UI | `#root` | 1 |
| Decorations, marks, watermark | portaled to `<body>` | 2 |

Both details matter: a `position:fixed` element with `z-index:auto` sits at level 0 of the root
stacking context and is covered by anything with a positive z-index, so the decoration layer needs
a number; and this plugin gives `#root` `z-index:1`, which makes it a stacking context — a
decoration layer left inside `#root` would be trapped in that context and could never cover the
frame.

## Compatibility

- DSH client plugin (`dsh.client.platform = "web"`); Host half has zero dependencies, Node ≥ 20.
- Keep **Appearance** set to **dark**: the palette is a dark theme, and in light mode a few
  components may lack contrast.

## License

MIT. The background image is supplied by the user and its copyright belongs to its original author;
this repository does not include it — drop your own into `assets/background.png`.
