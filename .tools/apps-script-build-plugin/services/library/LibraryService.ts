import { createRequire } from "node:module";
import { basename, dirname, relative, resolve } from "node:path";
import type { iLibraryVendor, iPluginContext } from "../../interface.js";
import { FileSystem } from "../../core/FileSystem.js";
import { installedNames } from "../../core/Globals.js";

const DEFAULT_MANIFEST = ".library-manifest.json";

/**
 * Ships third-party and hand-written scripts into the clasp root as global scripts.
 *
 * Apps Script has no module loader: every pushed file shares one global scope, so a
 * dependency must arrive as a script that installs its own global (`MakerJs`, ...)
 * rather than as an `import`. This service turns `libraries.vendors` into those
 * scripts and keeps an ownership manifest so it can delete only what it generated.
 */
export class LibraryService {
  private readonly root: string;
  private readonly outputRoot: string;
  private readonly dist: string;
  private readonly manifestFile: string;
  private readonly vendors: Record<string, iLibraryVendor>;
  private readonly minify: boolean;
  private readonly target: string;
  private generated: string[] = [];
  private previous = new Set<string>();

  constructor (private readonly context: iPluginContext) {
    this.root = context.root;
    this.outputRoot = FileSystem.resolve(context.root, context.paths?.outputRoot || "dist");
    this.dist = context.libraries?.dist || "library";
    this.manifestFile = FileSystem.resolve(context.root, context.libraries?.manifestFile || DEFAULT_MANIFEST);
    this.vendors = context.libraries?.vendors || {};
    this.minify = Boolean(context.vite?.minify);
    this.target = context.paths?.typescriptTarget || "ES2020";
  }

  /**
   * Emits every configured vendor, then validates the shared global scope.
   *
   * Rendering happens before any write: a rejected build leaves the previous
   * output intact instead of shipping a half-written library folder.
   *
   * @returns Absolute paths of the files this run wrote.
   */
  async compile(): Promise<string[]> {
    this.loadPrevious();

    if (Object.keys(this.vendors).length === 0) {
      this.removePrevious();
      this.writeManifest();
      return [];
    }

    const target = FileSystem.join(this.outputRoot, this.dist);
    const pending: Array<{ file: string; code: string; }> = [];
    for (const [name, vendor] of Object.entries(this.vendors)) {
      pending.push({ file: FileSystem.join(target, `${vendor.file || name}.js`), code: await this.render(name, vendor) });
    }

    this.assertNoCollisions(pending);

    FileSystem.ensureDirectory(target);
    this.removePrevious();
    for (const { file, code } of pending) {
      FileSystem.write(file, code);
      this.generated.push(file);
      console.log(`[Apps Script Library] Injected Vendor: -> ${basename(file)} (${Math.round(code.length / 1024)} KB)`);
    }

    this.writeManifest();
    return this.generated;
  }

  /** Removes only the files this service generated on the previous run. */
  clean(): void {
    this.loadPrevious();
    this.removePrevious();
    this.writeManifest();
  }

  /**
   * Rejects a vendor that collides with another pushed script in the shared global scope.
   *
   * Two server files that already declare the same name are left alone — that is the
   * TS pipeline's gate — but any vendor global clashing with a server name or with
   * another vendor fails here, before anything is written.
   *
   * @param pending - Vendors rendered for this run.
   * @throws When two scripts claim the same global name or the same output file.
   */
  assertNoCollisions(pending: Array<{ file: string; code: string; }>): void {
    const owners = new Map<string, string>();
    const claim = (name: string, file: string): void => {
      const existing = owners.get(name);
      if (existing && existing !== file) {
        throw new Error(
          `[Apps Script Library] Duplicate global \`${name}\` declared by ` +
          `${relative(this.root, existing)} and ${relative(this.root, file)}. ` +
          "Apps Script shares one global scope; rename or namespace one of them."
        );
      }
      owners.set(name, file);
    };

    // Server scripts already in the clasp root own their names first.
    const libraryDir = resolve(this.outputRoot, this.dist);
    if (FileSystem.exists(this.outputRoot)) {
      const scripts = FileSystem.listRecursive(this.outputRoot, (path) => {
        const relativePath = relative(this.outputRoot, path).replace(/\\/g, "/");
        return /\.(js|gs)$/i.test(path) && !relativePath.startsWith("public/");
      });
      for (const file of scripts) {
        if (resolve(file).startsWith(libraryDir) || this.previous.has(resolve(file))) continue;
        for (const name of installedNames(FileSystem.read(file), file)) claim(name, file);
      }
    }

    const files = new Set<string>();
    for (const { file, code } of pending) {
      const normalized = resolve(file);
      if (files.has(normalized)) {
        throw new Error(`[Apps Script Library] Two vendors target the same file: ${relative(this.root, file)}.`);
      }
      files.add(normalized);
      for (const name of installedNames(code, file)) claim(name, file);
    }
  }

  /**
   * Produces the script body for one vendor entry.
   *
   * @param name - Vendor key, used in error messages and the default file name.
   * @param vendor - Vendor configuration from `build.config.json`.
   * @returns Script source to write into the clasp root.
   */
  private async render(name: string, vendor: iLibraryVendor): Promise<string> {
    if (!vendor?.entry) {
      throw new Error(`[Apps Script Library] Vendor \`${name}\` is missing \`entry\`.`);
    }

    const source = vendor.source || "npm";
    const bundle = vendor.bundle ?? source === "npm";

    if (source === "local") {
      const file = FileSystem.resolve(this.root, vendor.entry);
      if (!FileSystem.exists(file)) {
        throw new Error(`[Apps Script Library] Vendor \`${name}\` local entry not found: ${vendor.entry}`);
      }
      if (!bundle) return FileSystem.read(file);
      return this.bundle(name, file, vendor);
    }

    const file = this.resolveModule(vendor.entry, name);
    return this.bundle(name, file, vendor);
  }

  /**
   * Resolves an npm specifier from the project root.
   *
   * @param specifier - Bare module specifier such as `makerjs`.
   * @param name - Vendor key, used in the failure message.
   * @returns Absolute path to the resolved entry file.
   */
  private resolveModule(specifier: string, name: string): string {
    try {
      return createRequire(FileSystem.join(this.root, "package.json")).resolve(specifier);
    } catch (error) {
      throw new Error(
        `[Apps Script Library] Vendor \`${name}\` could not resolve \`${specifier}\` from node_modules. ` +
        "Run `npm install` or fix the entry path.",
        { cause: error }
      );
    }
  }

  /**
   * Maps each external module specifier to the global an npm vendor installs.
   *
   * Keeping a dependency external only works when the same script is already
   * shipped by this channel; otherwise the bundle would reference a global that
   * never exists in the Apps Script scope.
   *
   * @param external - Module specifiers left out of the bundle.
   * @returns Specifier -> global name map for rolldown's `output.globals`.
   */
  private externalGlobals(external: string[]): Record<string, string> {
    const globals: Record<string, string> = {};
    for (const specifier of external) {
      const match = Object.entries(this.vendors).find(
        ([, vendor]) => (vendor.source || "npm") === "npm" && vendor.entry === specifier && vendor.global
      );
      if (!match) {
        throw new Error(
          `[Apps Script Library] External \`${specifier}\` has no npm vendor declaring its \`global\`.`
        );
      }
      globals[specifier] = match[1].global as string;
    }
    return globals;
  }

  /**
   * Bundles one entry into a single global-assigning script.
   *
   * @param name - Vendor key, used in error messages.
   * @param input - Absolute entry path.
   * @param vendor - Vendor configuration.
   * @returns Bundled script source.
   */
  private async bundle(name: string, input: string, vendor: iLibraryVendor): Promise<string> {
    if (!vendor.global) {
      throw new Error(
        `[Apps Script Library] Vendor \`${name}\` needs \`global\` when it is bundled; ` +
        "Apps Script scripts must install a named global."
      );
    }

    // Imported lazily so a config with no vendors never loads the bundler.
    const { build } = await import("rolldown");
    const external = vendor.external?.length ? vendor.external : undefined;
    const globals = external ? this.externalGlobals(external) : undefined;
    const result = await build({
      input,
      platform: "browser",
      external,
      write: false,
      // Apps Script V8 gaps on syntax newer than ES2020 (e.g. `??=`), so lower
      // every bundle to the same target the TypeScript sources use.
      transform: { target: vendor.target || this.target },
      output: {
        format: "iife",
        name: vendor.global,
        // `auto` lets a CommonJS package (makerjs) expose its whole export object as
        // the global, which is what server sources destructure from.
        exports: "auto",
        ...(globals ? { globals } : {}),
        minify: vendor.minify ?? this.minify,
        ...vendor.output,
      },
    });

    const bundle = Array.isArray(result) ? result[0] : result;
    const chunk = bundle?.output?.find((item: any) => item.type === "chunk");
    if (!chunk?.code) {
      throw new Error(`[Apps Script Library] Vendor \`${name}\` produced no output chunk.`);
    }
    return chunk.code;
  }

  private loadPrevious(): void {
    this.previous.clear();
    if (!FileSystem.exists(this.manifestFile)) return;

    let entries: unknown;
    try {
      entries = JSON.parse(FileSystem.read(this.manifestFile));
    } catch (error) {
      throw new Error(`[Apps Script Library] Invalid manifest: ${this.manifestFile}`, { cause: error });
    }
    if (!Array.isArray(entries)) {
      throw new Error(`[Apps Script Library] Invalid manifest format: ${this.manifestFile}`);
    }
    for (const entry of entries) {
      if (typeof entry !== "string") continue;
      const file = resolve(this.root, entry);
      if (relative(this.root, file).startsWith("..")) continue;
      this.previous.add(file);
    }
  }

  private removePrevious(): void {
    for (const file of this.previous) {
      if (FileSystem.exists(file)) FileSystem.remove(file);
    }
    this.previous.clear();
    this.generated = [];
  }

  private writeManifest(): void {
    FileSystem.ensureDirectory(dirname(this.manifestFile));
    FileSystem.write(
      this.manifestFile,
      JSON.stringify(this.generated.map((file) => FileSystem.relative(this.root, file)), null, 2)
    );
  }
}
