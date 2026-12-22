import ts from "typescript";
import { dirname, join, relative, resolve } from "path";
import { FileSystem } from "../../core/FileSystem.js";
import { iPluginContext } from "../../interface.js";

interface TsBuildOptions {
  sourceRoot?: string;
  clientSourceDir?: string;
  serverSourceDir?: string;
  generatedManifest?: string;
  target?: string;
}

/** Compiles TS sources into the existing client and server trees. */
export class TsService {
  private readonly root: string;
  private readonly sourceRoot: string;
  private readonly clientSourceDir: string;
  private readonly serverSourceDir: string;
  private readonly generatedManifest: string;
  private readonly target: ts.ScriptTarget;
  private generatedOutputs: string[] = [];
  private previousOutputs = new Set<string>();

  constructor (private readonly context: iPluginContext, options: TsBuildOptions = {}) {
    this.root = context.root;
    this.sourceRoot = resolve(this.root, options.sourceRoot || context.paths?.typescriptRoot || "src-ts");
    this.clientSourceDir = resolve(this.sourceRoot, options.clientSourceDir || "client");
    this.serverSourceDir = resolve(this.sourceRoot, options.serverSourceDir || "server");
    this.generatedManifest = resolve(this.root, options.generatedManifest || ".ts-build-manifest.json");
    this.target = this._getTarget(options.target || context.paths?.typescriptTarget || "ES2020");
  }

  /** Compile TS sources into paths.sourceRoot and paths.outputRoot before Vite resolves entries. */
  compile(): string[] {
    if (!FileSystem.exists(this.sourceRoot)) {
      throw new Error(`[Apps Script TS] Source directory not found: ${this.sourceRoot}`);
    }

    this._loadPreviousOutputs();
    const clientFiles = FileSystem.exists(this.clientSourceDir) ? this._listTypeScript(this.clientSourceDir) : [];
    const serverFiles = FileSystem.exists(this.serverSourceDir) ? this._listTypeScript(this.serverSourceDir) : [];
    if (clientFiles.length + serverFiles.length === 0) {
      this._removePreviousOutputs();
      FileSystem.ensureDirectory(dirname(this.generatedManifest));
      FileSystem.write(this.generatedManifest, "[]");
      console.log(`[Apps Script TS] No TypeScript sources found under ${this.sourceRoot}; continuing with configured JavaScript sources.`);
      return [];
    }

    const clientOutputRoot = resolve(this.root, this.context.paths?.sourceRoot || "src-client");
    const clientSourceOutputRoot = resolve(clientOutputRoot, "client");
    const serverOutputRoot = resolve(this.root, this.context.paths?.outputRoot || "src-server");
    const compiledOutputs = new Map<string, string>();
    const compiledSources = new Map<string, string>();
    const compiledClientFiles: string[] = [];

    for (const sourceFile of clientFiles) {
      const outputFile = this._getOutputPath(sourceFile, this.clientSourceDir, clientSourceOutputRoot);
      this._addCompiledOutput(compiledOutputs, sourceFile, outputFile, true);
      compiledClientFiles.push(outputFile);
    }

    for (const sourceFile of serverFiles) {
      const outputFile = this._getOutputPath(sourceFile, this.serverSourceDir, serverOutputRoot);
      this._addCompiledOutput(compiledOutputs, sourceFile, outputFile, false);
      compiledSources.set(outputFile, sourceFile);
    }

    const outputPaths = [...compiledOutputs.keys()];
    if (new Set(outputPaths).size !== outputPaths.length) {
      throw new Error("[Apps Script TS] Multiple TS source files map to the same JavaScript output path.");
    }

    this._assertNoCollisions(compiledOutputs, compiledSources, serverOutputRoot);

    this._removePreviousOutputs();
    for (const [outputFile, javascript] of compiledOutputs) {
      FileSystem.ensureDirectory(dirname(outputFile));
      FileSystem.write(outputFile, javascript);
      this.generatedOutputs.push(outputFile);
    }

    this._copyStaticServerFiles(serverOutputRoot);

    FileSystem.ensureDirectory(dirname(this.generatedManifest));
    FileSystem.write(
      this.generatedManifest,
      JSON.stringify(this.generatedOutputs.map((path) => relative(this.root, path)), null, 2)
    );
    console.log(
      `[Apps Script TS] Compiled ${clientFiles.length} client and ${serverFiles.length} server file(s).`
    );
    return compiledClientFiles;
  }

  /** Remove only the generated files listed in this service's ownership manifest. */
  clean(): void {
    this._loadPreviousOutputs();
    this._removePreviousOutputs();
  }

  /**
   * Mirrors non-TypeScript server assets (e.g. `appsscript.json`) from `src-ts/server`
   * into the clasp root so `src-server` is fully generated.
   */
  private _copyStaticServerFiles(serverOutputRoot: string): void {
    if (!FileSystem.exists(this.serverSourceDir)) return;
    const files = FileSystem.listRecursive(this.serverSourceDir, (path) => !/\.tsx?$/i.test(path));
    for (const sourceFile of files) {
      const outputFile = resolve(serverOutputRoot, relative(this.serverSourceDir, sourceFile));
      FileSystem.ensureDirectory(dirname(outputFile));
      FileSystem.write(outputFile, FileSystem.read(sourceFile));
      this.generatedOutputs.push(outputFile);
    }
  }

  private _getOutputPath(sourceFile: string, inputRoot: string, outputRoot: string): string {
    const relativeOutput = relative(inputRoot, sourceFile).replace(/\.tsx?$/i, ".js");
    const outputFile = resolve(outputRoot, relativeOutput);
    if (inputRoot === this.serverSourceDir) {
      const normalizedOutput = relative(outputRoot, outputFile).replace(/\\/g, "/");
      const manifest = this.context.paths?.manifestFile || ".build-manifest.json";
      const include = this.context.paths?.includeFile || "include.js";

      if (normalizedOutput === include || normalizedOutput === manifest ||
        normalizedOutput.startsWith("client/") || normalizedOutput.startsWith("library/")) {
        throw new Error(`[Apps Script TS] Refusing to overwrite a build-generated server path: ${normalizedOutput}`);
      }
    }
    return outputFile;
  }

  private _removePreviousOutputs(): void {
    this.generatedOutputs = [];
    for (const output of this.previousOutputs) {
      if (FileSystem.exists(output)) FileSystem.remove(output);
    }
    this.previousOutputs.clear();
    if (FileSystem.exists(this.generatedManifest)) FileSystem.remove(this.generatedManifest);
  }

  private _loadPreviousOutputs(): void {
    this.previousOutputs.clear();
    if (!FileSystem.exists(this.generatedManifest)) return;

    let previous: string[];
    try {
      previous = JSON.parse(FileSystem.read(this.generatedManifest)) as string[];
    } catch (error) {
      throw new Error(`[Apps Script TS] Invalid generated-output manifest: ${this.generatedManifest}`, { cause: error });
    }
    if (!Array.isArray(previous) || previous.some((entry) => typeof entry !== "string")) {
      throw new Error(`[Apps Script TS] Invalid generated-output manifest format: ${this.generatedManifest}`);
    }
    for (const relativePath of previous) {
      const output = resolve(this.root, relativePath);
      const relativeOutput = relative(this.root, output);
      if (relativeOutput.startsWith("..") || relativeOutput.startsWith("/")) continue;
      this.previousOutputs.add(output);
    }
  }

  private _addCompiledOutput(
    outputs: Map<string, string>,
    sourceFile: string,
    outputFile: string,
    allowModules: boolean
  ): void {
    if (outputs.has(outputFile)) {
      throw new Error(`[Apps Script TS] Multiple TS sources map to ${relative(this.root, outputFile)}`);
    }
    outputs.set(outputFile, this._transpile(sourceFile, allowModules));
  }

  private _transpile(sourceFile: string, allowModules: boolean): string {
    const source = FileSystem.read(sourceFile);
    const prepared = allowModules ? source : this._stripModuleSyntax(source, sourceFile);
    const compilerOptions: ts.CompilerOptions = {
      target: this.target,
      // Server/shared module syntax is stripped before transpile, so `None` is not
      // needed (and is deprecated in TS 6). A stripped file parses as a script and
      // emits no import/export or `export {}` marker.
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      sourceMap: false,
      inlineSourceMap: false,
      removeComments: false,
      rewriteRelativeImportExtensions: true,
    };

    const result = ts.transpileModule(prepared, {
      fileName: sourceFile,
      reportDiagnostics: true,
      compilerOptions,
    });

    const errors = (result.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
    if (errors.length) {
      const details = errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")).join("\n");
      throw new Error(`[Apps Script TS] Could not compile ${relative(this.root, sourceFile)}:\n${details}`);
    }

    return result.outputText;
  }

  /**
   * Removes module syntax from one server/shared source so the file runs as an
   * Apps Script global script: imports become globals, `export`/`default` modifiers
   * are stripped, and dynamic import or `export default` are rejected.
   */
  private _stripModuleSyntax(source: string, sourceFile: string): string {
    const sf = ts.createSourceFile(sourceFile, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const edits: Array<{ start: number; end: number; }> = [];
    const remove = (start: number, end: number): void => {
      if (source[end] === "\r" && source[end + 1] === "\n") end += 2;
      else if (source[end] === "\n") end += 1;
      edits.push({ start, end });
    };

    for (const statement of sf.statements) {
      if (
        ts.isImportDeclaration(statement) ||
        ts.isImportEqualsDeclaration(statement) ||
        ts.isExportDeclaration(statement)
      ) {
        remove(statement.getStart(sf), statement.getEnd());
        continue;
      }
      if (ts.isExportAssignment(statement)) {
        throw new Error(
          `[Apps Script TS] ${relative(this.root, sourceFile)} uses \`export default\`; ` +
          "server sources must declare named symbols."
        );
      }
      const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
      for (const modifier of modifiers || []) {
        if (modifier.kind !== ts.SyntaxKind.ExportKeyword && modifier.kind !== ts.SyntaxKind.DefaultKeyword) continue;
        const start = modifier.getStart(sf);
        let end = modifier.getEnd();
        while (end < source.length && (source[end] === " " || source[end] === "\t")) end += 1;
        edits.push({ start, end });
      }
    }

    if (this._hasDynamicModuleSyntax(sf)) {
      throw new Error(
        `[Apps Script TS] ${relative(this.root, sourceFile)} uses dynamic \`import()\` or \`import.meta\`; ` +
        "Apps Script global scripts cannot resolve modules at runtime."
      );
    }

    let output = source;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      output = output.slice(0, edit.start) + output.slice(edit.end);
    }
    return output;
  }

  private _hasDynamicModuleSyntax(sf: ts.SourceFile): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
      if (found) return;
      if (
        (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) ||
        (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword)
      ) {
        found = true;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
  }

  /** Names a generated or existing script declares in the shared Apps Script global scope. */
  private _runtimeNames(code: string, fileName: string): string[] {
    const sf = ts.createSourceFile(
      fileName,
      code,
      ts.ScriptTarget.Latest,
      true,
      /\.js$/i.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS
    );
    const names: string[] = [];
    for (const statement of sf.statements) {
      if (
        (ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
        statement.name
      ) {
        names.push(statement.name.text);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
        }
      }
    }
    return names;
  }

  /** Rejects any two scripts declaring the same global name in the shared GAS scope. */
  private _assertNoCollisions(
    outputs: Map<string, string>,
    sources: Map<string, string>,
    serverOutputRoot: string
  ): void {
    const declarations = new Map<string, string>();
    const add = (name: string, origin: string): void => {
      const existing = declarations.get(name);
      if (existing && existing !== origin) {
        throw new Error(
          `[Apps Script TS] Duplicate global \`${name}\` declared by ` +
          `${relative(this.root, existing)} and ${relative(this.root, origin)}. ` +
          "Apps Script shares one global scope; rename one of them."
        );
      }
      declarations.set(name, origin);
    };

    for (const [outputFile, code] of outputs) {
      const origin = sources.get(outputFile);
      if (!origin) continue;
      for (const name of this._runtimeNames(code, outputFile)) add(name, origin);
    }

    const replacing = new Set(outputs.keys());
    const existingFiles = FileSystem.exists(serverOutputRoot)
      ? FileSystem.listRecursive(serverOutputRoot, (path) => {
        const relativePath = relative(serverOutputRoot, path).replace(/\\/g, "/");
        return /\.js$/i.test(path) && !relativePath.startsWith("public/");
      })
      : [];
    for (const existingFile of existingFiles) {
      const normalized = resolve(existingFile);
      if (replacing.has(normalized) || this.previousOutputs.has(normalized)) continue;
      const code = FileSystem.read(existingFile);
      for (const name of this._runtimeNames(code, existingFile)) add(name, existingFile);
    }
  }

  private _listTypeScript(directory: string): string[] {
    return FileSystem.listRecursive(directory, (path) =>
      /\.tsx?$/i.test(path) && !/\.d\.ts$/i.test(path)
    );
  }

  private _getTarget(target: string): ts.ScriptTarget {
    const enumName = target.toUpperCase();
    const value = (ts.ScriptTarget as unknown as Record<string, ts.ScriptTarget>)[enumName];
    if (value === undefined) throw new Error(`[Apps Script TS] Unsupported TypeScript target: ${target}`);
    return value;
  }
}
