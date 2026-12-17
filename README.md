# Parametric Dieline Maker

A standalone web client for generating parametric packaging dielines — corrugated boxes, paper boxes, envelopes and paper bags — from a 21-model catalogue. Pick a category, a model and its dimensions, then request the dieline as SVG.

> **Live client:** <https://sieteminerva.github.io/parametric-dieline-maker/>

This repository ships the **browser client only**. The Apps Script backend (dieline generator, REST gateway and job log, under `src/` in the private workspace) is intentionally not published here; the client reaches it through a deployed web app URL.

---

## How it works

```txt
pack.list.json ──► app/form.ts ──► cascade form ──┐
  (catalogue)     (schema)        (category →     │
                                   model → fields)│
                                                  ▼
                                       app/home.ts (controller)
                                                  │  @aio-ui/http-service
                                                  ▼
                                   Apps Script gateway
                                   ?action=generate&type=…&width=…
                                                  │
                     ┌────────────────────────────┼────────────────────────────┐
                     ▼                            ▼                            ▼
          Dieline tab (<img>)             Info tab (JSON)              3D View tab (geometry)
```

1. **Catalogue** — `app/pack.list.json` lists every model with its category, default dimensions and flap types. `app/form.ts` turns it into the form schema.
2. **Cascade** — choosing a category mounts that category's model list; choosing a model mounts only the fields the model actually defines (length, thickness, corner radius, flaps). The selected model's defaults prefill the dimension fields.
3. **Request** — `app/home.ts` handles the form's `formSubmit` event and calls the gateway once through `ctx.http` (`@aio-ui/http-service`). Empty fields are omitted, so the server falls back to the same catalogue defaults.
4. **Response** — the JSON envelope `{ success, message, data }` fills three tabs: the SVG dieline (as an `<img>` with a data URI `src`), model/config/material/cost info, and the raw geometry JSON.
5. **Framework** — the UI is assembled with [AIO-UI](https://github.com/sieteminerva/AIO-UI) (`@aio-ui/core`, `form`, `input`, `tab`, `message`, `http-service`), bundled by Vite.

---

## Features

- 21 parametric models across four categories, driven directly by `app/pack.list.json`.
- Cascading form with per-model defaults and flap selection.
- Three-tab preview: **Dieline** (SVG image), **Info** (config, material, cost), **3D View** (raw geometry).
- Responsive layout with a transparent loading mask and centered spinner.
- Zero-config deployment: GitHub Actions builds `dist/public` and publishes it to GitHub Pages.

---

## Project layout

| Path                             | Role                                                                 |
| -------------------------------- | -------------------------------------------------------------------- |
| `app/main.ts`                    | Entry: registers modules (`HttpService`, renderer, storage) and page |
| `app/pages.ts`                   | Home page tree (tab preview + form)                                   |
| `app/form.ts`                    | Form schema built from `pack.list.json` with cascade conditions       |
| `app/home.ts`                    | Page controller: submit → HTTP generate → paint the preview tabs      |
| `app/registry.ts`, `app/assets.ts` | Component registry and lazy module/CSS (`?inline`) loaders         |
| `app/pack.list.json`             | Model catalogue (categories, defaults, flaps)                         |
| `public/`                        | Static assets (favicon, service worker, sample CSVs)                  |
| `.github/workflows/deploy-pages.yml` | Build and deploy the client to GitHub Pages                       |
| `vite.config.ts`                 | Vite config: client build to `dist/public` with relative `base`       |

---

## Development

Requirements: Node.js 20+.

```bash
npm install
```

Create a `.env` file pointing at the deployed Apps Script gateway:

```dotenv
VITE_DEPLOYMENT_URL=https://script.google.com/macros/s/<deployment-id>/exec
```

Then run the dev server and quality gates:

```bash
npm run dev            # Vite dev server
npm run typecheck:app  # typecheck assert for app/
npm run build:client   # production client → dist/public
```

> `npm run build` (GAS mode) and the `src/` server sources belong to the private
> workspace and are not part of this repository.

---

## Deployment

Pushes to `main` trigger `.github/workflows/deploy-pages.yml`:

1. `npm ci`
2. `npm run build:client` with `VITE_DEPLOYMENT_URL`
3. Upload `dist/public` and deploy to GitHub Pages

The workflow reads the repository variable `VITE_DEPLOYMENT_URL` when set; otherwise it
falls back to the current public gateway URL. The client build uses a relative `base`
(`./`), so the same output also works from any sub-path.

To enable Pages on a fresh fork: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

---

## Gateway contract

The client calls the Apps Script web app with `GET`:

| Purpose   | Request                                                               |
| --------- | --------------------------------------------------------------------- |
| Generate  | `?action=generate&type=CB01&width=100&height=60&thickness=2&corner=5` |
| Overrides | `depth`, `flapModel=TYPE_1,TYPE_2`, `raw=1` (includes geometry)       |

Response envelope:

```json
{
  "statusCode": 200,
  "success": true,
  "message": "Dieline generated successfully.",
  "data": {
    "model": "CB01",
    "category": "Corrugated Box",
    "config": { "width": 100, "height": 60, "depth": 100, "thickness": 2, "radius": 5 },
    "info": { "dimmension": { "width": 663, "height": 377 }, "material": 2150, "cost": 53750 },
    "image": "data:image/svg+xml;charset=utf-8,%3Csvg…",
    "geometry": { "models": { "…": {} } }
  }
}
```

`@aio-ui/http-service` resolves the whole envelope when `success` is `true`, and throws
with the server's `message` otherwise.
