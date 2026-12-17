# Library Service

Vendor channel for the Apps Script Vite plugin: ships third-party and hand-written
scripts into the clasp root as global scripts.

## Purpose

Apps Script has no module loader. Every pushed file runs in one shared global scope,
so a dependency cannot arrive as an `import` — it has to be a script that installs its
own global (`MakerJs`, `_`, ...). `TsService` strips `import`/`export` from server
sources for exactly that reason, which leaves any imported package as a bare global
reference with nothing defining it.

This service closes that gap. It turns `libraries.vendors` into the missing scripts,
bundles npm packages into a single IIFE that assigns the global, and keeps an
ownership manifest so a later build deletes only what it generated.

## Main Files

- `LibraryService.ts` — resolves, bundles, writes and validates the vendor channel.
- `../../core/Globals.ts` — reads the global names a script declares or installs.
- `../../interface.ts` — `iLibraryConfig` / `iLibraryVendor` contract.
- `../../config/ConfigFactory.ts` — `library()` defaults.

## Configuration

```jsonc
{
  "libraries": {
    "dist": "library",
    "manifestFile": ".library-manifest.json",
    "vendors": {
      "makerjs": { "source": "npm", "entry": "makerjs", "global": "MakerJs" },
    },
  },
}
```

| Key            | Type                             | Default                    | Meaning                                                    |
| -------------- | -------------------------------- | -------------------------- | ---------------------------------------------------------- |
| `dist`         | `string`                         | `"library"`                | Folder inside the clasp root that receives vendor scripts. |
| `manifestFile` | `string`                         | `".library-manifest.json"` | Repo-relative manifest of files this channel owns.         |
| `vendors`      | `Record<string, iLibraryVendor>` | `{}`                       | Scripts to ship. The key is the vendor name.               |

`iLibraryVendor`:

| Key        | Type               | Default                               | Meaning                                                                               |
| ---------- | ------------------ | ------------------------------------- | ------------------------------------------------------------------------------------- |
| `source`   | `"npm" \| "local"` | `"npm"`                               | Resolve through `node_modules` or read a repo file.                                   |
| `entry`    | `string`           | —                                     | Module specifier (`npm`) or repo-relative path (`local`).                             |
| `global`   | `string`           | —                                     | Global the bundle assigns; required when bundling.                                    |
| `file`     | `string`           | vendor key                            | Output file name inside `dist` (`.js` appended).                                      |
| `bundle`   | `boolean`          | `true` for `npm`, `false` for `local` | Bundle instead of copying.                                                            |
| `external` | `string[]`         | —                                     | Specifiers left out of the bundle; read from the shared global scope.                 |
| `minify`   | `boolean`          | `vite.minify`                         | Overrides minification for this vendor.                                               |
| `target`   | `string`           | `paths.typescriptTarget`              | ES level the bundle is lowered to; Apps Script V8 rejects newer syntax such as `??=`. |
| `output`   | `object`           | —                                     | Extra rolldown output options (`exports`, `footer`, ...).                             |

### Examples

npm package, bundled and minified:

```jsonc
"vendors": {
  "makerjs": { "source": "npm", "entry": "makerjs", "global": "MakerJs", "minify": true }
}
```

Hand-written script that already assigns its own global (copied verbatim):

```jsonc
"vendors": {
  "helpers": { "source": "local", "entry": "vendor/helpers.js" }
}
```

Local ES module that needs bundling:

```jsonc
"vendors": {
  "helpers": { "source": "local", "entry": "vendor/helpers.ts", "global": "Helpers", "bundle": true }
}
```

Local bundle that inlines its npm dependency (preferred — one self-contained file):

```jsonc
"vendors": {
  "dieline": { "source": "local", "entry": "src/pack-generator-v1/index.ts", "global": "PackGenerator", "bundle": true, "minify": true }
}
```

No `external` here: `makerjs` is bundled into `dieline.js`. Apps Script runs files in an
order you do not control (alphabetical here), so `external` globals are a trap: the
consumer can execute before the provider global exists and read `undefined`.

Use `external` only when a second bundle is genuinely needed and the load order is safe:

```jsonc
"vendors": {
  "makerjs": { "source": "npm", "entry": "makerjs", "global": "MakerJs", "minify": true },
  "dieline": { "source": "local", "entry": "src/pack-generator-v1/index.ts", "global": "PackGenerator", "bundle": true, "external": ["makerjs"] }
}
```

Each `external` specifier is resolved through `output.globals` to the `global` of the
npm vendor that declares it, so the bundle references `MakerJs` at runtime instead of
including a second copy. A specifier with no matching npm vendor fails the build.

## Flow

1. `index.ts` pushes the `apps-script-library` plugin **last**, so its `generateBundle`
   hook runs after the HTML writer has cleaned and refilled the output root.
2. `LibraryService.compile()` reads the previous manifest, renders every vendor in
   memory (no writes yet), and validates globals.
3. Only when validation passes does it remove stale files, write the new scripts,
   log each artifact, and rewrite the manifest.

A failed build therefore leaves the previous `dist/library` untouched instead of
shipping a half-written folder.

## Collision Rule

Apps Script merges every pushed script into one global scope, so two scripts declaring
the same top-level name break the deployment. Before writing, the service compares the
globals each vendor installs against the names already declared by the other scripts in
the clasp root. A clash fails the build with both file paths.

Two existing server files that already collide are not reported here — that is
`TsService`'s gate — so this channel only rejects collisions it introduces.

## Notes

- `exports: "auto"` is used so a CommonJS package (`makerjs`) exposes its whole export
  object as the global that server sources destructure from.
- Bundles are IIFE + `platform: "browser"`: no `require` at runtime, which Apps Script
  could not satisfy anyway.
- Keep an eye on size: the clasp root is uploaded as-is, and minified bundles are still
  hundreds of KB for larger libraries.
- The manifest is git-ignored; it is build state, not source.
- `external` only maps to an npm vendor's `global`; declaring a local vendor as an
  external dependency is not supported because a copied local file has no guaranteed
  global name.
- Prefer inlining dependencies over `external`: Apps Script picks its own file execution
  order, and a consumer reading a provider global too early gets `undefined`.
