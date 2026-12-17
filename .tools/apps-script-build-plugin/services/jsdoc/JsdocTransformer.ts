import { JsdocParser } from "./JsdocParser.js";

/**
 * Describes the structured input accepted by `injectDocsTemplate`.
 *
 * @typedef {Object} DocTemplateData
 * @property {string} [description] - Short description used in the generated doc block.
 * @property {{ name: string; type: string; description?: string }[]} [params] - Parameter definitions.
 * @property {{ type: string; description?: string }} [returns] - Return value metadata.
 * @property {{ tag: string; value: string }[]} [customTags] - Extra tags to append to the block.
 */
export interface DocTemplateData {
  description?: string;
  params?: { name: string; type: string; description?: string }[];
  returns?: { type: string; description?: string };
  customTags?: { tag: string; value: string }[];
}

/**
 * Rewrites or injects JSDoc metadata into source text.
 *
 * @summary
 * This transformer can append module metadata, inject structured doc templates, create missing
 * doc blocks, and normalize intersection type tags across an entire source file.
 */
export class JsdocTransformer {
  /**
   * Appends JSDoc metadata.
   *
   * @param {string} code - Source text to rewrite.
   * @param {string} symbolName - Symbol whose doc block should be updated.
   * @param {string} moduleName - Module name to inject into the doc metadata.
   * @returns {string} Updated source text with module-level JSDoc metadata.
   * @summary
   * The method locates the target doc block, injects `@memberof` and `@see` tags when missing,
   * and rewrites `@extends` values to reference the module namespace correctly.
   */
  static appendModuleMetadata(code: string, symbolName: string, moduleName: string) {
    try {
      // Step 1: Locate the target declaration and its closest doc block.
      const position = JsdocParser.findDeclarationPosition(code, symbolName);

      if (position === -1) {
        return code;
      }

      const before = code.slice(0, position);

      const blockStart = before.lastIndexOf("/**");

      if (blockStart === -1) {
        return code;
      }

      const blockEnd = code.indexOf("*/", blockStart);

      if (blockEnd === -1 || blockEnd > position) {
        return code;
      }

      let block = code.slice(blockStart, blockEnd + 2);

      // Step 2: Skip blocks that were already processed.
      if (/@memberof\s+module:/.test(block)) {
        return code;
      }

      // Step 3: Normalize extends so module references do not double-prefix.
      block = block.replace(/@extends\s+([^\s\*]+)/g, (match, parent) => {
        if (parent.startsWith("module:")) {
          return match;
        }

        return `@extends module:${moduleName}.${parent}`;
      });

      const injections = [];

      injections.push(` * @memberof module:${moduleName}`);

      /*
       * Avoid duplicate @see.
       */
      if (!/@see\s+/.test(block)) {
        injections.push(` * @see module:${moduleName}.${symbolName}`);
      }

      const injected = block.replace(
        /\*\/\s*$/,
        [...injections, " */"].join("\n"),
      );

      return code.slice(0, blockStart) + injected + code.slice(blockEnd + 2);
    } catch (error) {
      console.error(`[JsdocTransformer] Error in appendModuleMetadata for ${symbolName}:`, error);
      throw error;
    }
  }

  /**
   * Inserts a raw or structured doc template above a targeted declaration.
   *
   * @param {string} code - Source text to rewrite.
   * @param {string} targetName - Declaration name to target.
   * @param {string | DocTemplateData} template - Raw JSDoc string or structured template data.
   * @returns {string} Updated source text with the generated doc block inserted.
   * @summary
   * The method resolves the declaration location, builds a doc block from the provided template,
   * and inserts it above the matched declaration without changing the declaration itself.
   */
  static injectDocsTemplate(
    code: string,
    targetName: string,
    template: string | DocTemplateData
  ): string {
    try {
      const position = JsdocParser.findDeclarationPosition(code, targetName);
      if (position === -1) return code;

      const before = code.slice(0, position);
      const lastLineBreak = before.lastIndexOf("\n");
      const indent = lastLineBreak === -1 ? "" : before.slice(lastLineBreak + 1);

      let blockString = "";
      if (typeof template === "string") {
        blockString = template.trim();
      } else {
        const typeTag = JsdocParser.determineDeclarationType(code, position);
        const lines: string[] = ["/**"];

        lines.push(` * ${template.description || typeTag}`);

        if (template.params) {
          for (const p of template.params) {
            lines.push(` * @param {${p.type}} ${p.name}${p.description ? ` ${p.description}` : ""}`);
          }
        }

        if (template.returns) {
          lines.push(` * @returns {${template.returns.type}}${template.returns.description ? ` ${template.returns.description}` : ""}`);
        }

        if (template.customTags) {
          for (const t of template.customTags) {
            lines.push(` * ${t.tag} ${t.value}`);
          }
        }

        lines.push(" */");
        blockString = lines.join("\n");
      }

      const localizedBlock = blockString
        .split(/\r?\n/)
        .map((line, i) => (i === 0 ? line : indent + line))
        .join("\n") + `\n${indent}`;

      // Step 2: Prefer replacing an existing empty gap between a doc block and declaration.
      const blockStart = before.lastIndexOf("/**");
      const blockEnd = code.indexOf("*/", blockStart);

      if (blockStart !== -1 && blockEnd !== -1 && blockEnd <= position) {
        const middleGap = code.slice(blockEnd + 2, position);
        if (/^\s*$/.test(middleGap)) {
          const cleanInsertPos = before.lastIndexOf("\n", blockStart);
          const prefixIndex = cleanInsertPos === -1 ? 0 : cleanInsertPos + 1;
          return code.slice(0, prefixIndex) + localizedBlock + code.slice(position);
        }
      }

      const insertPos = lastLineBreak === -1 ? position : lastLineBreak + 1;
      return code.slice(0, insertPos) + localizedBlock + code.slice(insertPos);
    } catch (error) {
      console.error(`[JsdocTransformer] Error in injectDocsTemplate for ${targetName}:`, error);
      throw error;
    }
  }

  static ensureDocBlock(code: string, symbolName: string): string {
    try {
      // Step 1: Find the target declaration and check whether a doc block already exists.
      const position = JsdocParser.findDeclarationPosition(code, symbolName);
      if (position === -1) return code;

      const before = code.slice(0, position);
      const blockStart = before.lastIndexOf("/**");
      const blockEnd = code.indexOf("*/", blockStart);

      /* 
      console.log("[inside ensureDocBlock before guards]", {
        symbolName,
        position,
        blockStart,
        blockEnd,
        existingBlock:
          blockStart !== -1
            ? code.slice(blockStart, blockEnd + 2)
            : null
      }); 
      */

      // Step 2: Preserve an existing doc block when it sits directly above the declaration.
      if (blockStart !== -1 && blockEnd !== -1 && blockEnd <= position) {
        const middleGap = code.slice(blockEnd + 2, position);
        if (/^\s*$/.test(middleGap)) {
          return code;
        }
      }

      const lastLineBreak = before.lastIndexOf("\n");
      const indent = lastLineBreak === -1 ? "" : before.slice(lastLineBreak + 1);
      const tag = JsdocParser.determineDeclarationType(code, position);

      const generatedBlock = ["/**", ` * ${tag}`, ` */\n${indent}`].join("\n");
      const insertPosition = lastLineBreak === -1 ? position : lastLineBreak + 1;

      return code.slice(0, insertPosition) + generatedBlock + code.slice(insertPosition);
    } catch (error) {
      console.error(`[JsdocTransformer] Error in ensureDocBlock for ${symbolName}:`, error);
      throw error;
    }
  }

  static injectMetadata(
    code: string,
    symbolName: string,
    moduleName: string,
    customTagName: string = "@memberof"
  ): string {
    try {
      // Step 1: Guarantee that a doc block exists before trying to mutate metadata.
      let updated = this.ensureDocBlock(code, symbolName);

      const position = JsdocParser.findDeclarationPosition(updated, symbolName);

      if (position === -1) return updated;

      const before = updated.slice(0, position);
      const blockStart = before.lastIndexOf("/**");
      const blockEnd = updated.indexOf("*/", blockStart);

      if (blockStart === -1 || blockEnd === -1 || blockEnd > position) return updated;



      let block = updated.slice(blockStart, blockEnd + 2);

      // Step 2: Skip duplicate metadata injections.
      const tagEscape = customTagName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      const duplicateRegex = new RegExp(`${tagEscape}\\s+module:${moduleName}`);
      if (duplicateRegex.test(block)) return updated;

      block = block.replace(/@extends\s+([^\s\*]+)/g, (match, parent) => {
        return parent.startsWith("module:") ? match : `@extends module:${moduleName}.${parent}`;
      });

      const injections = [` * ${customTagName} module:${moduleName}`];
      if (!/@see\s+/.test(block)) {
        injections.push(` * @see module:${moduleName}.${symbolName}`);
      }

      const lastBreak = block.lastIndexOf("\n");
      const indentMatch = lastBreak === -1 ? " " : block.slice(lastBreak).replace(/\n/, "").replace(/\*\/.*$/, "");

      const injectedBlock = block.replace(/\*\/\s*$/, injections.join("\n" + indentMatch) + `\n${indentMatch}*/`);

      return updated.slice(0, blockStart) + injectedBlock + updated.slice(blockEnd + 2);
    } catch (error) {
      console.error(`[JsdocTransformer] Error in injectMetadata for ${symbolName}:`, error);
      throw error;
    }
  }


  /**
   * Normalizes intersection types inside JSDoc blocks.
   *
   * @param {string} code - Source text to rewrite.
   * @returns {string} Updated source text with normalized intersection annotations.
   * @summary
   * The method strips inline import() fragments, finds doc blocks with intersection types,
   * and rewrites them into a more doc-friendly union layout.
   */
  static transformIntersectionTags(code: string): string {
    try {
      // Step 1: Remove inline import() fragments from all type definitions.
      const importRegex = /import\s*\((?:['"`][^'"`]+['"`])\)\s*\./g;
      let updatedCode = code.replace(importRegex, "");

      // Step 2: Walk every JSDoc block and normalize the tags that contain intersections.
      const jsdocBlockRegex = /\/\*\*([\s\S]*?)\*\//g;

      return updatedCode.replace(jsdocBlockRegex, (fullBlock) => {
        // Step 3: Find tags that contain at least one ampersand inside their curly braces.
        const tagRegex = /@(typedef|type|returns|property|param)\s*\{([^}]+&[^}]+)\}(.*)/g;

        if (!tagRegex.test(fullBlock)) return fullBlock;

        tagRegex.lastIndex = 0;
        const intersectionsFound: string[] = [];

        // Step 4: Rewrite the affected tag content inside the current block buffer.
        let updatedBlock = fullBlock.replace(tagRegex, (match, tagName, typeContent, restOfLine) => {
          let intersectionFormat = "";
          let primaryFallbackType = "";

          // Check if this intersection block contains union pipe sections (|)
          if (typeContent.includes("|")) {
            // Step 5: Split into distinct intersection groups and normalize each part.
            const unionGroups = typeContent.split("|").map((g: string) => g.trim());
            const processedGroups: string[] = [];

            for (const group of unionGroups) {
              if (group.includes("&")) {
                const parts = group.split("&").map((p: string) => p.trim());
                processedGroups.push(`(${parts.join(" | ")})`);

                // Keep the first structural element as the fallback type base.
                if (!primaryFallbackType) primaryFallbackType = parts[0];
              } else {
                processedGroups.push(group);
                if (!primaryFallbackType) primaryFallbackType = group;
              }
            }

            // Step 6: Reassemble the normalized intersection into a union-friendly format.
            intersectionFormat = processedGroups.join(" | ");
          } else {
            // Standard single intersection block scenario: e.g., "A & B"
            const parts = typeContent.split("&").map((p: string) => p.trim());
            intersectionFormat = parts.join(" | ");
            primaryFallbackType = parts[0];
          }

          // Save the unique intersection layout tag
          intersectionsFound.push(` * @intersection {${intersectionFormat}}`);

          // Modify the original tag to use only the clean, isolated primary fallback type
          return `@${tagName} {${primaryFallbackType}}${restOfLine}`;
        });

        // Step 7: Insert the extracted @intersection tags directly under the opening doc boundary.
        if (intersectionsFound.length > 0) {
          const insertionIndex = updatedBlock.indexOf("/**") + 3;
          const breakDelimiter = updatedBlock.includes("\r\n") ? "\r\n" : "\n";

          const sampleLine = updatedBlock.split(/\r?\n/)[1] || " *";
          const indent = sampleLine.match(/^(\s*\*?)/)?.[1] || " *";

          // Keep a space or structural indentation clean right after the asterisks
          const cleanInjections = intersectionsFound.map(line => {
            const trimmed = line.trim();
            return trimmed.startsWith("*") ? `${indent.slice(0, -1)}${trimmed}` : `${indent}${trimmed}`;
          });

          const joinedInjections = breakDelimiter + cleanInjections.join(breakDelimiter);
          updatedBlock = updatedBlock.slice(0, insertionIndex) + joinedInjections + updatedBlock.slice(insertionIndex);
        }

        return updatedBlock;
      });
    } catch (error) {
      console.error("[JsdocTransformer] Error in transformIntersectionTags:", error);
      throw error;
    }
  }
}
