# JSDoc Service

This folder contains the docs-generation pipeline for the Apps Script Vite plugin.

## Purpose

- Rewrite source files so JSDoc can extract consistent module metadata.
- Normalize exports, namespaces, and doc blocks before the docs build runs.
- Generate docs entry indexes and reorganize transformed output into module folders.

## Main Files

- `JsdocService.ts` orchestrates the docs pipeline.
- `JsdocRegistry.ts` loads docs sources and groups them by module.
- `JsdocTransformer.ts` rewrites and injects JSDoc metadata.
- `JsdocParser.ts` provides declaration and doc-block parsing helpers.
- `JsdocEntry.ts` detects exports and generates index files.
- `index.ts` exposes the Vite plugin entry point.

## Flow

1. Vite calls the plugin hooks in `index.ts`.
2. `JsdocService` injects exports and metadata during transform.
3. `JsdocRegistry` collects module metadata from the configured docs sources.
4. `JsdocEntry` writes generated index files during bundle finalization.

