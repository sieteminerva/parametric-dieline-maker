# create-page.mjs

Scaffold one page end-to-end, wired as a **modal opened from the spreadsheet menu**.

One command creates both halves and the glue between them: the client controller + entry +
config slot + type, and the server view + menu item + menu trigger + consumer wrapper +
`initPage` branch + build entries. The page itself starts empty — header plus one body
container — so the builders are the only thing left to write.

```bash
node .tools/scripts/create-page.mjs gallery
```

## Usage

```
node .tools/scripts/create-page.mjs <page-name> [--title "Nice Title"] [--menu "🧩 Menu Label"]
```

| Argument | Required | Meaning |
| --- | --- | --- |
| `<page-name>` | yes | Kebab, snake, camel or space separated (`site-settings`, `siteSettings`, `site settings`). Tokens are derived from it. |
| `--title` | no | Header title and trigger modal title. Default: the name in Title Case. |
| `--menu` | no | Custom-menu label. Default: `🧩 <Title>`. |

Examples:

```bash
node .tools/scripts/create-page.mjs gallery
node .tools/scripts/create-page.mjs site-settings --title "Site Settings" --menu "🧩 Site Settings"
```

## Naming rules

For `site-settings`:

| Token | Value | Used for |
| --- | --- | --- |
| `kebab` | `site-settings` | view `NAME`, route, file names, CSS class, page id `<kebab>-page` |
| `Pascal` | `SiteSettings` | class, entry builder, typedef, trigger method |
| `camel` | `siteSettings` | `UI_DEFAULT_CONFIG` slot, `_pageKey`, `config.<camel>` |
| `UPPER` | `SITE_SETTINGS` | `VIEWS.<UPPER>`, `UI_<UPPER>_PAGE_CONFIG` |

A trailing `page` word is treated as the suffix, not a word: `demo-page` becomes `Demo` /
`demo` / `DemoPageController`, never `DemoPagePage`.

## What it creates

### Client

| File | Content |
| --- | --- |
| `src-client/pages/<Pascal>PageController.js` | `extends BasePageController`, `_pageKey`, config slot, `render()` = header + one empty body (`<kebab>-body`) with a `TODO`. |
| `src-client/page-<kebab>.js` | `build<Pascal>Page(options)` — reads `data` from the runtime like the other entries. |

### Client, edited in place

| File | Insert |
| --- | --- |
| `src-client/pages/shared/ClientConfig.js` | `UI_<UPPER>_PAGE_CONFIG` + the `<camel>` slot in `UI_DEFAULT_CONFIG`. |
| `src-client/client.types.js` | `ClientTypes.<Pascal>PageConfig` typedef + property on `PageControllerConfig`. |
| `build.config.json` | `src-client/page-<kebab>.js` entry + controller `dist` to `src-server/client/Controllers/`. |

### Server

| File | Insert |
| --- | --- |
| `src-server/manifest.js` | `VIEWS.<UPPER>` and a `MENU_SCHEMA` item (`menuTriggerShow<Pascal>Modal`) before ⚙️ Settings. |
| `src-server/MenuTriggers.js` | `Show<Pascal>Modal: () => lib.guiService.createModal("<kebab>", …)`. |
| `src-consumer/Code.js` | `menuTriggerShow<Pascal>Modal()` wrapper. |
| `src-server/template/index.html` | `view === "<kebab>"` branch calling `build<Pascal>Page()`. |

## Wiring flow

```
MENU_SCHEMA item
  → menuTriggerShow<Pascal>Modal()          (src-consumer/Code.js)
    → menuTrigger.Show<Pascal>Modal()       (src-server/MenuTriggers.js)
      → guiService.createModal("<kebab>")   (VIEWS.<UPPER>)
        → template/index.html: view === "<kebab>"
          → build<Pascal>Page()             (src-client/page-<kebab>.js)
            → <Pascal>PageController.render()
```

There is **no nav entry** on purpose: the page is a modal, opened from the sheet menu. Add a
link in `src-client/main.js` yourself if the page also needs a dev route.

## After generating

1. Fill `src-client/pages/<Pascal>PageController.js` — the body builder is the page.
2. If the page reads stored data, add the branch to `_loadData` / `_updateData` in
   `src-server/template/server-script.html` and a `CORE` method, then mirror it in
   `src-client/mockup-data.js` so `npm run dev` shows the same values.
3. Gates:

```bash
npx tsc -p jsconfig.json --noEmit
npm run dev      # mock runtime
npm run build    # gas:multi
```

## Behaviour of the script itself

- **Idempotent.** Existing files are never overwritten (`· already exists`), and an insert
  whose marker is already present is skipped (`· already wired`). Re-run after a partial
  failure without duplicating anything.
- **Marker-based edits.** Every `insert()` names a unique anchor and a marker string; when the
  anchor is missing it warns (`! anchor not found … wire it by hand`) instead of guessing.
- **EOL-aware.** Multi-line anchors are converted to the target file's line ending, so CRLF
  files match too.
- **JSON is parsed.** `build.config.json` is read and written with `JSON.parse` /
  `JSON.stringify`, never patched as text.

## See also

- `.tools/scripts/create-page.mjs` — the generator.
- `src-client/TASK.md` · `src-server/TASK.md` — current leftovers per band.
