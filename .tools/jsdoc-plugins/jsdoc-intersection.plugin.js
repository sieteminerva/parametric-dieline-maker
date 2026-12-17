import { mkdirSync, writeFileSync } from "fs";
import { basename, join } from "path";

/**
 *=============================================
 * Extract Properties for Debug
 *=============================================
 */
function _extractProps(d) {
  return {
    kind: d.kind,
    name: d.name,
    longname: d.longname,
    memberof: d.memberof,
    scope: d.scope,
    augments: d.augments,
    alias: d.alias,
    meta: d.meta
      ? {
          filename: d.meta.filename,
          lineno: d.meta.lineno,
        }
      : undefined,
    params: d.params,
    returns: d.returns,
    type: d.type,
    intersections: d.intersections,
  };
}

function _splitTopLevel(type, separator) {
  const result = [];
  let depth = 0;
  let current = "";

  for (const ch of type) {
    if ("<([".includes(ch)) depth++;
    else if (">)]".includes(ch)) depth--;

    if (ch === separator && depth === 0) {
      if (current.trim()) result.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }

  if (current.trim()) {
    result.push(current.trim());
  }

  return result;
}

function _getParserSafeType(type) {
  const primaryTypes = _splitTopLevel(type, "|").map((union) => _splitTopLevel(union, "&")[0]);
  return [...new Set(primaryTypes)].join(" | ");
}

function _splitTopLevelUnion(type) {
  const result = [];

  let depth = 0;
  let current = "";

  for (let i = 0; i < type.length; i++) {
    const ch = type[i];

    if (ch === "<" || ch === "(" || ch === "[" || ch === "{") {
      depth++;
    }

    if (ch === ">" || ch === ")" || ch === "]" || ch === "}") {
      depth--;
    }

    if (ch === "|" && depth === 0) {
      result.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  if (current.trim()) {
    result.push(current.trim());
  }

  return result;
}

function _buildIntersectionVariants(fullType) {
  return _splitTopLevelUnion(fullType)
    .map((variant) => variant.trim())
    .filter(Boolean)
    .map((variant) => {
      // A & B  ->  A | B
      return variant.replace(/\s*&\s*/g, " | ");
    });
}

function _hasIntersectionTag(block) {
  return /@intersection\s+\{[^}]+\}/.test(block);
}

function _normalizeIntersection(block, pattern, hasIntersection) {
  // Fix: Return the modified block back to the caller
  return block.replace(pattern, (match, prefix, type, suffix) => {
    if (!type.includes("&")) {
      return match;
    }
    const primary = _getParserSafeType(type);
    const normalized = `${prefix}{${primary}}${suffix}`;

    if (hasIntersection) {
      return normalized;
    }
    // Fix: Dynamic formatting to maintain smooth comment block margins
    return normalized + `\n * @intersection {${type}}`;
  });
}

function runIntersectionNormalizer(source) {
  // Fix: Removed trailing '?' on tags so they do not trigger soft mismatches
  const RGX_RETURNS = /^(\s*\*\s*@returns?\s+)\{([^}]+)\}(.*)$/gm;
  const RGX_PROPERTY = /^(\s*\*\s*@property\s+)\{([^}]+)\}(.*)$/gm;
  const RGX_PARAM = /^(\s*\*\s*@param\s+)\{([^}]+)\}(.*)$/gm;
  const RGX_TYPEDEF = /^(\s*\*\s*@typedef\s+)\{([^}]+)\}(.*)$/gm;
  const RGX_TYPE = /^(\s*\*\s*@type\s+)\{([^}]+)\}(.*)$/gm;

  // Fix: Explicitly match complete JSDoc blocks instead of empty strings
  return source.replace(/\/\*\*[\s\S]*?\*\//g, (block) => {
    const hasIntersection = _hasIntersectionTag(block);
    let updatedBlock = block;

    // Fix: Sequentially transform the block, not the full source file
    for (const RGX of [RGX_RETURNS, RGX_PROPERTY, RGX_PARAM, RGX_TYPEDEF, RGX_TYPE]) {
      updatedBlock = _normalizeIntersection(updatedBlock, RGX, hasIntersection);
    }

    return updatedBlock;
  });
}

/**
 * Converts a string like "A & B & C" into HTML link segments "{@link A} & {@link B} & {@link C}"
 */
function _buildIntersectionLinks(fullTypeString) {
  const individualTypes = _splitTopLevel(fullTypeString);
  return individualTypes.map((t) => `{@link ${t}}`).join(" & ");
}

/**
 * Defined Custom Tag @intersection
 */
export function defineTags(dictionary) {
  dictionary.defineTag("intersection", {
    mustHaveValue: true,
    canHaveType: false,
    canHaveName: false,
    onTagged(doclet, tag) {
      console.log("FOUND @intersection:", tag.value);
      const match = tag.value.match(/^\{(.+)\}$/);

      if (!match) return;

      doclet.intersections ??= [];

      doclet.intersections.push({
        fullType: match[1],
      });
    },
  });
}

export const handlers = {
  beforeParse(e) {
    const original = e.source;
    console.log("RUN @intersection Normalizer");
    e.source = runIntersectionNormalizer(original);

    const DEBUG_ON = true;

    if (DEBUG_ON) {
      mkdirSync(".docs-debug", { recursive: true });

      writeFileSync(join(".docs-debug", `${basename(e.filename)}.normalized.js`), e.source);
    }
  },

  parseBegin(e) {
    // Ready to track pipeline chunks
  },

  newDoclet(e) {
    // Intentionally empty: tags are mapped cleanly via defineTags hook
  },

  parseComplete(e) {
    for (const doclet of e.doclets) {
      //-------------

      if (!doclet.intersections?.length) continue;

      for (const itx of doclet.intersections) {
        const names = _buildIntersectionVariants(itx.fullType);

        // Scenario 1: Parameters
        if (itx.tag === "param" && doclet.params) {
          const param = doclet.params.find((p) => p.name === itx.target);

          if (param) {
            param.intersection = itx.fullType;

            if (param.type) {
              param.type.names = [...new Set([...(param.type.names || []), ...names])];
            }
          }
        }

        // Scenario 2: Return values
        else if (doclet.returns) {
          for (const ret of doclet.returns) {
            ret.intersection = itx.fullType;

            if (ret.type) {
              ret.type.names = [...new Set(names)];

              // PATCH FOR GETTERS
              if (doclet.kind === "member" && doclet.returns?.length && !doclet.params?.length) {
                doclet.type ??= {};

                doclet.type.intersection = itx.fullType;
                doclet.type.names = [...new Set(names)];
              }
            }
          }
        }

        // Scenario 3: Types, Typedefs, and Properties
        else if (["type", "typedef", "property"].includes(itx.tag)) {
          const targetList = doclet.properties ?? doclet.property ?? [];

          const prop = targetList.find((p) => p.name === itx.target);

          const targetObj = prop || doclet;

          targetObj.intersection = itx.fullType;

          if (targetObj.type) {
            targetObj.type.names = [...new Set([...(targetObj.type.names || []), ...names])];
          }
        }
      }
    }
  },

  processingComplete(e) {
    const DEBUG_ON = true; // Turn true to inspect outputs
    if (!DEBUG_ON) return;

    const doclets = e.doclets;
    const debugCollection = [];

    for (const d of doclets) {
      // Collect filtered elements to verify transformations
      if (d.params || d.returns || d.type || d.intersections) {
        debugCollection.push(_extractProps(d));
      }
    }

    const outDir = ".docs-debug";
    mkdirSync(outDir, { recursive: true });

    console.log("Writing structural debug intersection files...");
    writeFileSync(join(outDir, "intersections.json"), JSON.stringify(debugCollection, null, 2));
  },
};
