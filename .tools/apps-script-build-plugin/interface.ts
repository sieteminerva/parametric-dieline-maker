export type iCompilerMode = "single" | "page" | "multi" | "docs";

export interface iGeneratedFileData {
  filepath: string;
  content: string;
}

export interface iDocsMeta {
  path: string;
  module?: string;
  namespace?: string;
  exports?: string[];
}

export interface iDocsModuleIndex {
  [moduleName: string]: string[];
}



export interface iBuildRegistry {
  dependencies: Record<string, string[]>;

  index: {
    client: Record<string, string>;
    library: Record<string, string>;
    unified: Record<string, string>;
  };

  includes?: {
    client: string[];
    library: string[];
    unified: string[];
  };

  server?: string[];
}

export interface iPluginConfig {
  docs?: iDocsConfig;
  html?: iHtmlConfig;
  libraries?: iLibraryConfig;
  deploy?: Partial<iDeployConfig>;
  files?: iBuildFileConfig[];
  vite?: iViteConfig;
  auth?: Record<string, any>;
}

export interface iViteConfig {
  singleOutputName?: string;
  namespace?: string;
  outDir?: string;
  compiler?: iCompilerMode | "docs";
  singleFileOutput?: boolean;
  tempDir?: string,
  command?: string;
  mode?: string;
  isWatch?: boolean;
  minify?: boolean;
  format?: string;
  comments?: boolean;
  preserveModules?: boolean;
}

/**
 * PluginContext is composed of:
 *
 * 1. Normalized plugin configuration spread at the top level.
 * 2. Runtime state populated during execution.
 *
 * Reserved runtime properties:
 * - root
 * - vite
 * - manifest
 * - cache
 */
export interface iPluginContext extends iPluginConfig {
  root: string;
  paths?: iBuildPathsConfig;
  cdn?: iCdnConfig;
  groups?: { client: iHtmlConfig, library: iLibraryConfig; };
  vite?: iViteConfig;
  manifest?: string | Record<string, unknown>;
  tests?: iTestsConfig;

  /**
   * Ephemeral runtime cache shared between features
   * during a single build execution.
   *
   * Do not assume values survive across watch rebuilds.
   */
  cache?: Map<string, unknown>;
  bundle?: any;
}

export interface iLibraryConfig {
  sourceMatch?: string[];
  dist?: string;
  /** Ownership manifest listing every file this channel generated. */
  manifestFile?: string;
  /** Third-party or local scripts shipped as Apps Script global scripts. */
  vendors?: Record<string, iLibraryVendor>;
  [key: string]: any;
}

/**
 * One script the library channel owns in the clasp root.
 *
 * Apps Script runs every pushed file in one shared global scope, so a dependency
 * cannot stay an `import`: it must either already be a global script (`local`)
 * or be bundled into one (`npm`). `global` is the name the bundle assigns, and
 * the name server sources reference without importing anything.
 */
export interface iLibraryVendor {
  /** `npm` resolves through `node_modules`; `local` reads a repo file. */
  source?: "npm" | "local";
  /** Module specifier (`npm`) or repo-relative file path (`local`). */
  entry: string;
  /** Global name assigned by the bundle; required when the source is bundled. */
  global?: string;
  /** Output file name inside `libraries.dist`; defaults to the vendor key. */
  file?: string;
  /** Bundle instead of copying. Defaults to `true` for `npm`, `false` for `local`. */
  bundle?: boolean;
  /** Overrides `libraries.minify` for this vendor. */
  minify?: boolean;
  /**
   * ES target the bundle is lowered to, e.g. `es2020`. Defaults to
   * `paths.typescriptTarget`. Apps Script's V8 rejects some later syntax
   * (logical assignment `??=`, `||=`, `&&=`), so minified npm bundles must be
   * lowered rather than shipped at the bundler's `esnext` default.
   */
  target?: string;
  /**
   * Module specifiers left out of the bundle and read from the shared global scope
   * instead. Each one is mapped to the `global` of another npm vendor so the
   * dependency ships once.
   */
  external?: string[];
  /** Extra rolldown output settings (e.g. `exports`, `footer`). */
  output?: Record<string, any>;
}

export interface iHtmlConfig {
  enabled?: boolean;
  tempDir?: string;
  sourceMatch?: string[];
  dist?: string;
  singleFileOutput?: boolean;
  [key: string]: any;
}

export interface iDocsEntryConfig {
  src: string;
  description?: string;
  moduleName?: string;
  includes?: string[];
  [key: string]: any;
}

export interface iDocsTemplateConfig {
  generated?: boolean;
  author?: boolean;
  includeDate?: boolean;
  blockComment?: string;
}

export interface iDocsConfig {
  enabled?: boolean;
  tempDir?: string;
  outDir?: string;
  debugDir?: string;
  template?: iDocsTemplateConfig;
  includePattern?: RegExp;
  excludePattern?: RegExp;
  entries?: iDocsEntryConfig[];
  jsDocEnabled?: boolean;
}

export interface iDeployConfig {
  enabled?: boolean;
  scriptId?: string;
  rootDir?: string;
}

/**
 * Test shipping policy.
 *
 * `clasp push` copies whatever the ignore rules allow, so the build — not the
 * developer — owns that answer. With `enabled: false` every clasp root gets a
 * generated block in `.claspignore` that re-ignores the test paths (last match wins).
 */
export interface iTestsConfig {
  enabled?: boolean;
  /** clasp roots whose `.claspignore` is kept in sync. */
  claspRoots?: string[];
  /** Paths re-ignored when tests are disabled. */
  patterns?: string[];
}

export interface iBuildPathsConfig {
  sourceRoot?: string;
  outputRoot?: string;
  tempDir?: string;
  manifestFile?: string;
  includeFile?: string;
  typescriptRoot?: string;
  typescriptTarget?: string;
}

export interface iBuildFileConfig {
  src: string;
  dist?: string;
}

/**
 * One CDN-delivered library shipped as global-script tags.
 *
 * The `gas` build never bundles these: `scripts`/`styles` become literal tags in
 * the page shell, and every specifier in `modules` is aliased to `bridge`, which
 * re-exports the runtime global installed by `scripts`.
 */
export interface iCdnEntry {
  /** Baked into `base` wherever the `{version}` token appears. */
  version?: string;
  /** Absolute URL prefix; `{version}` is substituted before the file name. */
  base?: string;
  /** Stylesheet files appended to every page, in order. */
  styles?: string[];
  /** Script files prepended to every page, in order. */
  scripts?: string[];
  /** Bare specifiers aliased to `bridge` during the `gas` build. */
  modules?: string[];
  /** Module that re-exports the global installed by `scripts`. */
  bridge?: string;
}

export type iCdnConfig = Record<string, iCdnEntry>;

export interface iBuildConfig {
  mode?: iCompilerMode;
  name?: string;
  minify?: boolean;
  comments?: boolean;
  preserveModules?: boolean;
  format?: string;
  htmlOutput?: boolean;
  singleFileOutput?: boolean;
  tempDir?: string;
  paths?: iBuildPathsConfig;
  docs?: iDocsConfig;
  libraries?: iLibraryConfig;
  clients?: iHtmlConfig;
  deploy?: iDeployConfig;
  cdn?: iCdnConfig;
  tests?: iTestsConfig;
  files?: iBuildFileConfig[];
}
