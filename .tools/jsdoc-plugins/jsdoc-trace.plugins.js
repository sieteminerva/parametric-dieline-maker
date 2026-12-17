import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

const doclets = [];

export const handlers = {
  newDoclet(e) {
    console.log("Trace Plugins Running...");
    doclets.push({
      kind: e.doclet.kind,
      name: e.doclet.name,
      longname: e.doclet.longname,
      memberof: e.doclet.memberof,
      scope: e.doclet.scope,
      augments: e.doclet.augments,
      alias: e.doclet.alias,
      access: e.doclet.access,
      meta: e.doclet.meta
        ? {
            filename: e.doclet.meta.filename,
            lineno: e.doclet.meta.lineno,
          }
        : undefined,
    });
  },

  processingComplete() {
    mkdirSync(".docs-debug", {
      recursive: true,
    });

    const grouped = new Map();
    const memberOfs = [];
    const classes = [];
    const methods = [];

    for (const d of doclets) {
      if (d.kind === "class") {
        classes.push(d);
      } else if (d.kind === "method") {
        methods.push(d);
      } else if (d.kind === "memberof") {
        memberOfs.push(d);
      }
      const key = `${d.kind}:${d.name}`;

      if (!grouped.has(key)) {
        grouped.set(key, []);
      }

      grouped.get(key).push(d);
    }

    const bundled = true;
    const prefix = "ExportModule_Memberof_See";
    const filePrefix = `${prefix || Date.now()}_`;
    const outDir = ".docs-debug";

    const duplicates = Array.from(grouped.values()).filter((x) => x.length > 1);

    // Membuat objek bundle dengan struktur parent property yang utuh
    const bundle = {};

    if (memberOfs.length > 0) bundle.memberOfs = memberOfs;
    if (classes.length > 0) bundle.classes = classes;
    if (methods.length > 0) bundle.methods = methods;
    if (duplicates.length > 0) bundle.duplicates = duplicates;

    // Doclets selalu dimasukkan sebagai parent property
    bundle.doclets = doclets;

    // Proses penulisan file tracing individu (hanya jika tidak di-bundle)
    if (!bundled) {
      for (const [key, data] of Object.entries(bundle)) {
        console.log(`Writing ${key} to tracing file...`);
        writeFileSync(join(outDir, `${filePrefix}${key}.json`), JSON.stringify(data, null, 2));
      }
    }

    // Selalu tulis berkas bundle utama dengan struktur yang rapi
    console.log("Writing complete doclets bundle to file...");
    writeFileSync(join(outDir, `${filePrefix}bundle.json`), JSON.stringify(bundle, null, 2));
  },
};
