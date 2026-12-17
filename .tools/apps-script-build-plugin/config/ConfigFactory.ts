import { iBuildConfig } from "../interface.js";

export class ConfigFactory {
  static array<T>(value: T[] | undefined): T[] {
    return Array.isArray(value) ? value : [];
  }

  static RegEx(value: string | RegExp | undefined, fallback: string): RegExp {
    if (value instanceof RegExp) {
      return value;
    }

    return new RegExp(value ?? fallback);
  }

  private static _set<T extends Record<string, any>>(
    config: Partial<T> | undefined,
    defaults: T,
  ): T {

    return Object.keys(defaults).reduce((result, key) => {

      result[key as keyof T] =
        config?.[key as keyof T] ??
        defaults[key as keyof T];

      return result;

    }, { ...defaults });

  }

  private static _build<T extends Record<string, any>>(
    defaults: T,
    config: Record<string, any> | undefined,
    pickProperties: (string | Record<string, string>)[] = []
  ): Record<string, any> {
    // 1. Gandakan objek defaults sejak awal (Shallow copy)
    // Jika config tidak ada, langsung kembalikan salinan ini
    const finalResult: Record<string, any> = { ...defaults };
    if (!config) return finalResult;

    // 2. Gabungkan nilai level pertama yang ada di config ke dalam finalResult
    for (const key in defaults) {
      if (Object.prototype.hasOwnProperty.call(defaults, key) && config[key] !== undefined) {
        finalResult[key] = config[key];
      }
    }

    // Helper cepat tanpa stack untuk mencari key hingga kedalaman maksimal 3 layer
    function findValueIn3Layers(obj: any, targetKey: string): any {
      if (!obj || typeof obj !== 'object') return undefined;

      // Layer 1
      if (Object.prototype.hasOwnProperty.call(obj, targetKey)) return obj[targetKey];

      // Masuk ke Layer 2
      for (const key1 in obj) {
        const layer2 = obj[key1];
        if (layer2 && typeof layer2 === 'object') {
          if (Object.prototype.hasOwnProperty.call(layer2, targetKey)) return layer2[targetKey];

          // Masuk ke Layer 3
          for (const key2 in layer2) {
            const layer3 = layer2[key2];
            if (layer3 && typeof layer3 === 'object') {
              if (Object.prototype.hasOwnProperty.call(layer3, targetKey)) return layer3[targetKey];
            }
          }
        }
      }
      return undefined;
    }

    // 3. Proses ekstraksi dan pemetaan ulang properti kustom
    for (let i = 0; i < pickProperties.length; i++) {
      const item = pickProperties[i];
      let sourceKey = "";
      let outputKey = "";

      if (typeof item === 'string') {
        sourceKey = item;
        outputKey = item;
      } else if (item && typeof item === 'object') {
        // Ambil pasangan properti pertama dari objek konfigurasi pemetaan
        const keys = Object.keys(item);
        if (keys.length > 0) {
          sourceKey = keys[0];       // misal: "outputRoot"
          outputKey = item[sourceKey]; // misal: "outDir"
        }
      }

      if (sourceKey) {
        const value = findValueIn3Layers(config, sourceKey);
        if (value !== undefined) {
          finalResult[outputKey] = value;
        }
      }
    }

    return finalResult;
  }



  static docs(config: iBuildConfig = {}, pickProps = []) {
    const b = this._build({
      enabled: !!config,
      tempDir: ".docs-temp",
      outDir: "",
      debugDir: "",
      entries: [],
      template: {
        generated: true,
        author: false,
        includeDate: true,
        blockComment: "",
      },
      includePattern: new RegExp(".+\\.js$"),
      excludePattern: new RegExp("(node_modules|\\.html$)"),
      jsDocEnabled: false
    }, config, pickProps);
    // console.log("[ConfigFactory.docs]", b);
    return b
  }

  static html(config = {} as iBuildConfig, pickProps: any[] = []) {
    // console.log("config", config)
    const b = this._build({
      tempDir: ".vite-temp",
      enabled: true,
      sourceMatch: ["pages/", "page-", "script.js", "style.css"],
      singleFileOutput: false,
      src: "",
      dist: "client",
    }, config, pickProps);
    // console.log("[ConfigFactory.html]", b);
    return b;
  }

  static library(config = {}, pickProps = []) {
    return this._build({
      enabled: true,
      sourceMatch: ["builders/"],
      dist: "library",
      manifestFile: ".library-manifest.json",
      vendors: {},
    }, config, pickProps);
  }

  static deploy(config = {}, pickProps = []) {
    return this._build({
      enabled: false,
      rootDir: ".",
    }, config, pickProps);
  }

  static vite(config: iBuildConfig = {}, pickProps = []) {
    const b = this._build({
      singleFileOutput: false,
      minify: "",
      singleOutputName: "",
      namespace: "",
      mode: "",
      compiler: "",
      tempDir: ".vite-temp",
      outDir: "src-server"
    }, config, pickProps);
    // console.log("[ConfigFactory.vite]", b);
    return b;
  }
}
