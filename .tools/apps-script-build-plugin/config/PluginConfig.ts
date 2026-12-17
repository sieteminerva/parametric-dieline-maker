import { iBuildConfig, iPluginConfig } from "../interface.js";
import { ConfigFactory } from "./ConfigFactory.js";

export class PluginConfig {

  static get(...configs: iBuildConfig[]): iPluginConfig {
    const config: iBuildConfig = Object.assign({}, ...configs);
    return {
      docs: ConfigFactory.docs(config.docs),

      html: PluginConfig.html(config),

      libraries: ConfigFactory.library(config.libraries),

      deploy: ConfigFactory.deploy(config.deploy),

      vite: ConfigFactory.vite(config),

      files: config.files ?? [],
    };
  }
  private static html(config: iBuildConfig) {
    return ConfigFactory.html(config, [{ "outputRoot": "outDir" }, { "sourceRoot": "src" }]);
  }
}
