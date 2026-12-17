export interface MethodMeta {
  name: string;
  isStatic: boolean;
  isAsync: boolean;
  isGetter: boolean;
  isSetter: boolean;
  parameters: string[];
}

/**
 * Parses source text to locate declarations and method metadata for JSDoc rewriting.
 *
 * @summary
 * This helper strips comments and strings for safe pattern matching, finds declaration
 * positions, extracts existing doc blocks, and inspects class methods for metadata.
 */
export class JsdocParser {
  /**
   * Generates a structural frame with comments and strings stripped 
   * to safely perform location matching without falling into literal traps.
   *
   * @param {string} code - Raw source text to sanitize.
   * @returns {string} Structural frame with comments and string literals replaced by spaces.
   * @summary
   * The method preserves string length while removing comment and literal content so later
   * regex-based declaration scans can run without matching text inside comments.
   */
  static getCleanSyntaxFrame(code: string): string {
    try {
      return code
        .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
        .replace(/\/\/.*$/gm, (m) => " ".repeat(m.length))
        .replace(/`(?:\\.|[^`])*`/g, (m) => " ".repeat(m.length))
        .replace(/'(?:\\.|[^'])*'/g, (m) => " ".repeat(m.length))
        .replace(/"(?:\\.|[^"])*"/g, (m) => " ".repeat(m.length));
    } catch (error) {
      console.error("[JsdocParser] Error in getCleanSyntaxFrame:", error);
      throw error;
    }
  }


  static findDeclarationPosition(
    code: string,
    symbolName: string
  ): number {
    try {
      // Step 1: Try direct declaration patterns first.
      const patterns = [
        new RegExp(`\\bexport\\s+class\\s+${symbolName}\\b`),
        new RegExp(`\\bclass\\s+${symbolName}\\b`),
        new RegExp(`\\bexport\\s+function\\s+${symbolName}\\b`),
        new RegExp(`\\bfunction\\s+${symbolName}\\b`),
        new RegExp(`\\bexport\\s+(?:const|let|var)\\s+${symbolName}\\b`),
        new RegExp(`\\b(?:const|let|var)\\s+${symbolName}\\b`),
      ];

      // const safeName = symbolName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      // const patterns = [
      //   new RegExp(`^\\s*export\\s+class\\s+${safeName}\\b`, "m"),
      //   new RegExp(`^\\s*export\\s+(?:async\\s+)?function\\s+${safeName}\\b`, "m"),
      //   new RegExp(`^\\s*export\\s+(?:const|let|var)\\s+${safeName}\\b`, "m"),
      //   new RegExp(`^\\s*export\\s*\\{[^}]*\\b${safeName}\\b[^}]*\\}`, "m"),
      //   new RegExp(`^\\s*class\\s+${safeName}\\b`, "m"),
      //   new RegExp(`^\\s*(?:async\\s+)?function\\s+${safeName}\\b`, "m"),
      //   new RegExp(`^\\s*(?:const|let|var)\\s+${safeName}\\b`, "m"),
      // ];

      for (const pattern of patterns) {
        const match = pattern.exec(code);

        if (match) {
          return match.index;
        }
      }

      return code.indexOf(symbolName);
    } catch (error) {
      console.error(`[JsdocParser] Error in findDeclarationPosition for ${symbolName}:`, error);
      throw error;
    }
  }

  /**
   * Extracts the nearest JSDoc block above a declaration.
   *
   * @param {string} code - Source text to search.
   * @param {string} symbolName - Declaration name to inspect.
   * @returns {string | null} The matched JSDoc block or `null` when none is found.
   * @summary
   * The method finds the declaration, then walks backward to the last `/**` block that ends
   * before the declaration position.
   */
  static extractJsdocBlock(code: string, symbolName: string): string | null {
    try {
      const position = this.findDeclarationPosition(code, symbolName);
      if (position === -1) return null;

      const before = code.slice(0, position);
      const start = before.lastIndexOf("/**");
      if (start === -1) return null;

      const end = code.indexOf("*/", start);
      if (end === -1 || end > position) return null;

      return code.slice(start, end + 2);
    } catch (error) {
      console.error(`[JsdocParser] Error in extractJsdocBlock for ${symbolName}:`, error);
      throw error;
    }
  }

  /**
   * Infers the declaration kind at a specific source position.
   *
   * @param {string} code - Source text to inspect.
   * @param {number} position - Character offset of the declaration.
   * @returns {"@class" | "@function" | "@constant" | "@var"} Best-effort declaration tag.
   * @summary
   * The method looks at a small code window starting at the declaration position and classifies
   * it into a coarse declaration type for doc generation.
   */
  static determineDeclarationType(code: string, position: number): "@class" | "@function" | "@constant" | "@var" {
    try {
      const snippet = code.slice(position, position + 80);
      if (/\bclass\b/.test(snippet)) return "@class";
      if (/\bfunction\b/.test(snippet)) return "@function";
      if (/\bconst\b/.test(snippet)) return "@constant";
      return "@var";
    } catch (error) {
      console.error(`[JsdocParser] Error in determineDeclarationType at position ${position}:`, error);
      throw error;
    }
  }

  /**
   * Extracts method metadata from a class body.
   *
   * @param {string} code - Source text containing the class declaration.
   * @param {string} className - Class name to inspect.
   * @returns {MethodMeta[]} Method metadata list for the matched class.
   * @summary
   * The method scans the class body with a method regex, then normalizes parameters and accessors
   * so downstream JSDoc generation can reflect the class API accurately.
   */
  static extractClassMethods(code: string, className: string): MethodMeta[] {
    try {
      const position = this.findDeclarationPosition(code, className);
      if (position === -1) return [];

      const startBraceIndex = code.indexOf("{", position);
      if (startBraceIndex === -1) return [];

      let scopeDepth = 1;
      let classBodyEnd = -1;

      const cleanChunk = this.getCleanSyntaxFrame(code.slice(startBraceIndex + 1));

      for (let i = 0; i < cleanChunk.length; i++) {
        if (cleanChunk[i] === "{") scopeDepth++;
        if (cleanChunk[i] === "}") scopeDepth--;
        if (scopeDepth === 0) {
          classBodyEnd = startBraceIndex + 1 + i;
          break;
        }
      }

      if (classBodyEnd === -1) return [];

      const classInnerContent = code.slice(startBraceIndex + 1, classBodyEnd);
      const methods: MethodMeta[] = [];

      // Step 1: Match standard class method signatures, including accessors and async/static forms.
      const methodRegex = /^\s*(?<static>static\s+)?(?<async>async\s+)?(?<accessor>get\s+|set\s+)?(?<generator>\*\s*)?(?<name>[A-Za-z0-9_$]+)\s*\((?<params>[^)]*)\)/gm;

      let match;
      while ((match = methodRegex.exec(classInnerContent)) !== null) {
        if (!match.groups) continue;

        const methodName = match.groups.name;
        if (["if", "for", "while", "switch", "catch"].includes(methodName)) continue;

        // Step 2: Split parameters while respecting nested destructuring braces and arrays.
        const rawParams = match.groups.params || "";
        const parameters: string[] = [];
        let currentParam = "";
        let braceCount = 0;
        let bracketCount = 0;

        for (let i = 0; i < rawParams.length; i++) {
          const char = rawParams[i];
          if (char === "{") braceCount++;
          if (char === "}") braceCount--;
          if (char === "[") bracketCount++;
          if (char === "]") bracketCount--;

          if (char === "," && braceCount === 0 && bracketCount === 0) {
            if (currentParam.trim()) parameters.push(currentParam.trim());
            currentParam = "";
          } else {
            currentParam += char;
          }
        }
        if (currentParam.trim()) parameters.push(currentParam.trim());

        methods.push({
          name: methodName,
          isStatic: !!match.groups.static,
          isAsync: !!match.groups.async,
          isGetter: match.groups.accessor?.trim() === "get",
          isSetter: match.groups.accessor?.trim() === "set",
          parameters: parameters
        });
      }

      return methods;
    } catch (error) {
      console.error(`[JsdocParser] Error in extractClassMethods for ${className}:`, error);
      throw error;
    }
  }
}
