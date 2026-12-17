import { JsdocParser } from "./JsdocParser.js";

/**
 * Represents one exported symbol discovered in a source file.
 *
 * @typedef {Object} SymbolEntry
 * @property {string} name - Symbol name.
 * @property {boolean} isDefault - Whether the symbol was exported as default.
 */
export interface SymbolEntry {
  name: string;
  isDefault: boolean;
}

/**
 * Represents one re-export index row used when generating module index files.
 *
 * @typedef {Object} IndexFileMeta
 * @property {string} importPath - Relative import path used by the generated index file.
 * @property {string[]} exports - Exported symbol names to re-export.
 */
export interface IndexFileMeta {
  importPath: string;
  exports: string[];
}

/**
 * Represents a generated file payload.
 *
 * @typedef {Object} EmittedFile
 * @property {string} code - File content to write.
 * @property {string} path - Destination path for the generated file.
 */
export interface EmittedFile {
  code: string;
  path: string;
}

/**
 * Extracts exported symbols and generates index file content for JSDoc builds.
 *
 * @summary
 * This helper discovers top-level exports, converts globals into exports when needed, and
 * synthesizes re-export index files from the discovered module metadata.
 */
export class JsdocEntry {
  /**
   * Detects top-level symbols from a raw code string using scope tracking.
   *
   * @param {string} code - Raw source text.
   * @returns {SymbolEntry[]} Exported symbol metadata.
   * @summary
   * The legacy implementation first scans formal ES exports and then falls back to a scope-aware
   * declaration scan on a cleaned syntax frame.
   */
  static detectExportSymbols_legacy(code: string): SymbolEntry[] {
    try {
      const results: SymbolEntry[] = [];

      // 1. Try formal ES Exports first
      for (const match of code.matchAll(
        /^\s*export\\s+(class|function|(?:const|let|var))\\s+([A-Za-z0-9_$]+)/gm
      )) {
        // console.log("[from detectExportSymbols1]", match)
        results.push({ name: match[2], isDefault: false });
      }

      if (results.length > 0) return results;

      // 2. Fallback to Top-Level Declaration Analysis using a fully cleaned syntax frame
      // This strips out all comments containing inline JSDoc import() signatures instantly!
      const cleanFrame = JsdocParser.getCleanSyntaxFrame(code);
      const lines = cleanFrame.split(/\r?\n/);
      let scopeDepth = 0;

      for (const line of lines) {
        // Check depth on the clean structural string line
        const opens = (line.match(/\{/g) || []).length;
        const closes = (line.match(/\}/g) || []).length;

        if (scopeDepth === 0) {
          const declarationMatch = line.match(
            /^\s*(class|function|const|let|var)\s+([A-Za-z0-9_$]+)/
          );
          // console.log("[from detectExportSymbols2]", declarationMatch)
          if (declarationMatch) {
            // Verify it's not a JavaScript keyword masquerading as a variable definition
            if (!["if", "for", "while", "switch", "return"].includes(declarationMatch[2])) {
              results.push({ name: declarationMatch[2], isDefault: false });
            }
          }
        }

        scopeDepth = Math.max(0, scopeDepth + (opens - closes));
      }

      return results;
    } catch (error) {
      console.error("[JsdocEntry] Error in detectExportSymbols_legacy:", error);
      throw error;
    }
  }

  static detectExportSymbols(code: string): SymbolEntry[] {
    try {
      const results: SymbolEntry[] = [];

      // Step 1: Try formal ES exports first.
      const formalExportRegex = /^\s*export\s+(class|function|const|let|var)\s+([A-Za-z0-9_$]+)/gm;
      for (const match of code.matchAll(formalExportRegex)) {
        results.push({ name: match[2], isDefault: false });
      }

      if (results.length > 0) return results;

      // Step 2: Fallback to top-level declaration analysis using a cleaned syntax frame.
      const cleanFrame = JsdocParser.getCleanSyntaxFrame(code);
      const lines = cleanFrame.split(/\r?\n/);
      let scopeDepth = 0;

      for (const line of lines) {
        const opens = (line.match(/\{/g) || []).length;
        const closes = (line.match(/\}/g) || []).length;

        if (scopeDepth === 0) {
          // Restored class, function, const, let, and var matching with optional export prefix
          const declarationMatch = line.match(
            /^\s*(?:export\s+)?(class|function|const|let|var)\s+([A-Za-z0-9_$]+)/
          );

          if (declarationMatch) {
            // Verify it's not a JavaScript keyword masquerading as a variable definition
            if (!["if", "for", "while", "switch", "return"].includes(declarationMatch[2])) {
              results.push({ name: declarationMatch[2], isDefault: false });
            }
          }
        }

        scopeDepth = Math.max(0, scopeDepth + (opens - closes));
      }

      return results;
    } catch (error) {
      console.error("[JsdocEntry] Error in detectExportSymbols:", error);
      throw error;
    }
  }

  /**
   * Mutates a raw code string, turning global definitions into export statements.
   *
   * @param {string} code - Raw source text.
   * @param {SymbolEntry[]} entries - Symbols to convert into exports.
   * @returns {string} Updated source text with export keywords injected.
   * @summary
   * The method rewrites matching class, function, and variable declarations so unexported
   * globals become usable module exports in the generated docs build.
   */
  static convertGlobalsToExports(code: string, entries: SymbolEntry[]): string {
    try {
      const symbols = entries.filter((e) => e && e.name && !e.isDefault).map((e) => e.name);
      let updated = code;

      for (const symbol of symbols) {
        const safeName = symbol.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
        const classRegex = new RegExp(`^class\\s+${safeName}\\b`, "m");
        const functionRegex = new RegExp(`^function\\s+${safeName}\\b`, "m");
        const variableRegex = new RegExp(`^(const|let|var)\\s+${safeName}\\b`, "m");

        if (classRegex.test(updated)) {
          updated = updated.replace(classRegex, `export class ${symbol}`);
          continue;
        }
        if (functionRegex.test(updated)) {
          updated = updated.replace(functionRegex, `export function ${symbol}`);
          continue;
        }
        if (variableRegex.test(updated)) {
          updated = updated.replace(variableRegex, (m, keyword) => `export ${keyword} ${symbol}`);
        }
      }
      return updated;
    } catch (error) {
      console.error("[JsdocEntry] Error in convertGlobalsToExports:", error);
      throw error;
    }
  }

  /**
   * Generates re-export index files for a module group.
   *
   * @param {string} moduleName - Module or group name for the generated index file.
   * @param {string} description - Description text for the generated index doc block.
   * @param {IndexFileMeta[]} filesMeta - File metadata describing imports and exports.
   * @param {string} [customTargetRoot] - Optional directory to place the generated index file in.
   * @returns {EmittedFile[]} Generated file payloads for the index entry.
   * @summary
   * The method collapses unique exports into import and re-export statements, wraps them in a
   * module-level JSDoc block, and returns the file payload without touching the filesystem.
   */
  static createIndexFiles(
    moduleName: string,
    description: string,
    filesMeta: IndexFileMeta[],
    customTargetRoot?: string
  ): EmittedFile[] {
    try {
      const imports: string[] = [];
      const exports: string[] = [];
      const emitted = new Set<string>();

      for (const file of filesMeta) {
        for (const symbol of file.exports) {
          if (!symbol || emitted.has(symbol)) continue;
          emitted.add(symbol);

          imports.push(`import { ${symbol} } from "${file.importPath}";`);
          exports.push(`  ${symbol},`);
        }
      }

      imports.sort();
      exports.sort();

      const lines = [...imports];
      if (imports.length) lines.push("");

      lines.push(
        "/**",
        ` * @module ${moduleName}`,
        description ? ` * @description ${description}` : " *",
        " * Auto-generated re-export index for documentation.",
        " */",
        `export const ${moduleName} = {`
      );

      if (exports.length) lines.push(...exports);
      lines.push("};", "");

      const finalPath = customTargetRoot
        ? `${customTargetRoot.replace(/[\\/]$/, "")}/index.js`
        : "index.js";

      return [{
        code: lines.join("\n"),
        path: finalPath
      }];
    } catch (error) {
      console.error(`[JsdocEntry] Error in createIndexFiles for module ${moduleName}:`, error);
      throw error;
    }
  }
}
