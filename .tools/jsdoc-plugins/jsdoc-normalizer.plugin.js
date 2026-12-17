import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

/*
 *=============================================
 *  MemberOF Extraction
 *
 *  JSDoc menggunakan '#' untuk method dan '~' untuk inner member.
 *  Contoh: "FormsPageController#showView" → "FormsPageController"
 *  Contoh: "BasePageController~_hideLoader" → "BasePageController"
 *=============================================
 */
function _getRootOwner(memberof) {
  if (!memberof) return null;

  return memberof.split("#")[0].split("~")[0].split(".")[0];
}

/*
 *=============================================
 *  Deduplicate Doclets
 *
 *  Menghapus duplikat berdasarkan kombinasi:
 *  kind, longname, memberof, filename, lineno
 *=============================================
 */
function _dedupeDoclets(doclets) {
  const seen = new Map();

  for (const doclet of doclets) {
    const key = [doclet.kind, doclet.longname, doclet.memberof, doclet.meta?.filename, doclet.meta?.lineno].join("|");

    if (!seen.has(key)) {
      seen.set(key, doclet);
    }
  }

  return [...seen.values()];
}

/*
 *=============================================
 *  Check for Malformed Doclets
 *
 *  Mendeteksi karakter newline yang tidak valid.
 *=============================================
 */
function _isMalformedDoclet(doclet) {
  return doclet.longname?.includes("\r") || doclet.memberof?.includes("\r") || doclet.name?.includes("\r");
}

/*
 *=============================================
 *  Class Scoring
 *
 *  Menghitung skor untuk menentukan prioritas class.
 *=============================================
 */
function _classScore(cls) {
  let score = 0;

  if (cls.longname?.includes("module:")) score += 100;
  if (cls.augments?.length) score += 10;
  if (cls.description) score += 1;

  return score;
}

/*
 *=============================================
 *  Extract Properties
 *
 *  Mengekstrak properti yang relevan untuk debug.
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
  };
}

function runTypeImportsNormalizer(source) {
  // search import only inside block comment
  return source.replace(/\/\*\*[\s\S]*?\*\//g, (comment) => comment.replace(/import\s*\(\s*["'][^"']+["']\s*\)\./g, ""));
}

/*
 *=============================================
 *  Normalize Identifiers
 *
 *  Menghapus prefix "exports."
 *=============================================
 */
function runIdentifierNormalizer(value) {
  if (!value) return value;
  return value.replace(/\bexports\./g, "");
}

export const handlers = {
  beforeParse(e) {
    console.log("SCANNING FILE AND REPLACING TYPE IMPORTS...");
    const original = e.source;
    e.source = runTypeImportsNormalizer(original);
  },
  parseBegin(e) {
    console.log("PARSING BEGIN...");
  },
  newDoclet(e) {
    const d = e.doclet;
    // Strip 'exports.' from any identifier
    d.name = runIdentifierNormalizer(d.name);
    d.longname = runIdentifierNormalizer(d.longname);
    d.memberof = runIdentifierNormalizer(d.memberof);
    d.alias = runIdentifierNormalizer(d.alias);
  },
  /**
   * Normalize doclets after parsing.
   * Remove duplicates and correct ownership.
   */
  parseComplete(e) {
    const doclets = e.doclets;
    // Pass 1: Collect and clean doclets
    const classes = [];
    const modules = [];
    const members = [];

    for (const d of doclets) {
      if (d.kind === "module") {
        modules.push(d);
      } else if (d.kind === "class") {
        classes.push(d);
      } else if (
        d.kind === "function" ||
        d.kind === "member" ||
        d.kind === "typedef" ||
        d.kind === "namespace" ||
        d.kind === "constant"
      ) {
        members.push(d);
      }
    }

    // Pass 2: Build ownership map
    const classMap = new Map();
    for (const cls of classes) {
      // If we already have this class and it's longer/has a module, keep it
      // Otherwise set it. (Prefer the one with a module if there are duplicates)
      const existing = classMap.get(cls.name);

      if (!existing || _classScore(cls) > _classScore(existing)) {
        classMap.set(cls.name, cls);
      }
    }

    // Pass 3: Normalize ownership
    for (const member of members) {
      if (member.memberof) {
        const rootOwner = _getRootOwner(member.memberof);
        const parentClass = classMap.get(rootOwner);

        if (parentClass && parentClass.longname && parentClass.longname !== member.memberof) {
          const oldMemberof = member.memberof;

          // Rewrite memberof consistently
          member.memberof = parentClass.longname;

          // Rewrite longname if it started with the old memberof (e.g. FormsPageController#method)
          if (member.longname && member.longname.startsWith(oldMemberof)) {
            member.longname = member.longname.replace(oldMemberof, parentClass.longname);
          }
        }
      }
    }

    // TODO get back to this later
    // e.doclets.length = 0;
    // e.doclets.push(..._dedupeDoclets(doclets));
    e.doclets = _dedupeDoclets(e.doclets);
  },
  /**
   * Normalize doclets after parsing.
   * Remove duplicates and correct ownership.
   */
  processingComplete(e) {
    // console.log(e);
    const DEBUG_ON = false; // manual switch off debug
    // const DEBUG_ENABLED = env.opts?.debug === true || env.args?.includes("--debug") || DEBUG_ON;
    if (!DEBUG_ON) return;

    //... do debug tasks
    const doclets = e.doclets;
    const classesNormalized = [];
    const functionsNormalized = [];
    const modulesNormalized = [];
    const malformed = [];

    for (const d of doclets) {
      if (d.kind === "class") {
        classesNormalized.push(_extractProps(d));
      } else if (
        d.kind === "function" ||
        d.kind === "member" ||
        d.kind === "typedef" ||
        d.kind === "namespace" ||
        d.kind === "constant"
      ) {
        functionsNormalized.push(_extractProps(d));
      } else if (d.kind === "module") {
        modulesNormalized.push(_extractProps(d));
      } else if (_isMalformedDoclet(d)) {
        malformed.push(d);
      }
    }

    // Pass 4: Emit debug output
    const outDir = ".docs-debug";
    mkdirSync(outDir, { recursive: true });

    console.log("Writing debug files...");
    writeFileSync(join(outDir, "classes-normalized.json"), JSON.stringify(classesNormalized, null, 2));
    writeFileSync(join(outDir, "functions-normalized.json"), JSON.stringify(functionsNormalized, null, 2));
    writeFileSync(join(outDir, "modules-normalized.json"), JSON.stringify(modulesNormalized, null, 2));
    writeFileSync(join(outDir, "malformed.json"), JSON.stringify(malformed, null, 2));
  },
};
