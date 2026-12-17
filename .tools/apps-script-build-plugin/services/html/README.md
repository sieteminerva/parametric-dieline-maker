# HTML Service

This folder contains the HTML build pipeline for the Apps Script Vite plugin.

## Purpose

- Convert Vite bundle output into Apps Script-friendly HTML wrapper files.
- Collect and route CSS assets for `single`, `page`, and `multi` compiler modes.
- Build the registry, dependency graph, manifest, and include artifacts used by the final output.

## Main Files

- `HtmlService.ts` orchestrates the full pipeline.
- `HtmlTransformer.ts` converts bundle entries into HTML payloads.
- `HtmlStylesheet.ts` collects and emits stylesheet wrappers.
- `HtmlRegistry.ts` builds grouped file indexes.
- `HtmlDependency.ts` builds dependency relationships.
- `HtmlManifest.ts` writes manifest and include files.
- `index.ts` exposes the Vite plugin entry point.

## Flow

1. Vite calls the plugin hooks in `index.ts`.
2. `HtmlService` rewrites build settings and transforms source modules.
3. `HtmlTransformer` and `HtmlStylesheet` produce HTML/CSS outputs.
4. `HtmlRegistry`, `HtmlDependency`, and `HtmlManifest` write the metadata files.

