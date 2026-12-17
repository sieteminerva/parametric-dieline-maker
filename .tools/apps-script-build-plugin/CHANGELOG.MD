# Changelog — Apps Script Build Plugin (local fork)

This copy is maintained for **AIO-ORCHESTRATOR-RAJUTAN** only. Upstream pattern:
`AIO-GAS-CMS/.tools/apps-script-build-plugin`.

## 2026-12-16

### Added

- `src-ts/shared/**` support. Shared TypeScript is compiled into `src-server/shared/**`
  as Apps Script global script code, so one module can serve both the Vite client
  (imported directly as TS) and the Apps Script server (transpiled copy).
- Global collision check before emit. Any two scripts — new TS output or existing
  `src-server/**/*.js` — declaring the same top-level runtime name now fail the build
  with both file paths. Apps Script shares one global scope.

### Changed

- `TsService` no longer rejects runtime `import`/`export` in `server/` and `shared/`
  sources. Module syntax is stripped from the AST before transpile:
  - `import` / `import type` declarations are dropped (symbols resolve as globals),
  - `export { … }` / `export * from` declarations are dropped,
  - `export` / `default` modifiers are removed from declarations,
  - `export default`, dynamic `import()` and `import.meta` still fail with a clear
    error because Apps Script cannot resolve them at runtime.
- Server/shared transpile runs with `module: ESNext` after stripping (TS 6 deprecates
  `module: None`), so no import/export or `export {}` survives into the emitted `.js`.

### Fixed

- Re-export facade chunks (e.g. `emit.js` = `export { Emit } from "./emit2.js"`) emitted as
  empty `<script></script>` partials. Facade chunks are now skipped instead of written.
- Shared chunks without `facadeModuleId` (e.g. `emit2.js`, `homepage.js`) were routed to
  `client/`. Classification now inspects `moduleIds`, so they land in `library/`.

### Changed — server sources

- `src-server/**/*.js` sources moved to `src-ts/server/**` (`Code`, `Orchestrator`,
  `manifest`, `Utils`, `Services/*`); `src-server` is now compiled output only (plus
  `appsscript.json`). Legacy server files carry `// @ts-nocheck` in `src-ts`.

### Build output

- Non-TypeScript files under `src-ts/server/**` (e.g. `appsscript.json`) are copied into
  `src-server/**` and tracked in `.ts-build-manifest.json`, so the clasp root is fully
  generated. `src-server/` is gitignored: delete it and run `npm run build:gas:ts:multi`.

### Server-only engine (2026-12-16 follow-up)

- Removed the `src-ts/shared` split (and its TsService shared pass): the engine is fully
  server-side in `src-ts/server`. `src-server` compiles 25 server files, no client entries.
- Plugin now supports a server-only build: when there are no client entries it gives Vite an
  empty virtual entry, skips the HTML phase, and removes stale `library/`/`client/` artifacts.
- Added `Services/Build.ts` + `prompt.ts` and the `build` action: the browser sends answers only;
  the orchestration (AI, retry, preset, CMS, files, Pages deploy) runs server-to-server.

### Notes

- Client TS (`src-ts/client/**`) is unchanged: it still transpiles as ESM and is
  bundled by Vite before `removeImportExport` runs on the chunk.
- `typescriptRoot`, `typescriptTarget`, and the new `shared/` subfolder are resolved
  from `build.config.json` → `paths.typescriptRoot`.
