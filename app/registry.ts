import { ComponentRegistry, type iComponentManifest } from "@aio-ui/core";

import { FORM_ADAPTER_MANIFEST } from "@aio-ui/form";
import { INPUT_MODULE_MANIFEST } from "@aio-ui/input";

import { componentAssets } from "./assets";

export const components = new ComponentRegistry(componentAssets);

components.register("tab" as any, (): iComponentManifest => ({
  path: "@aio-ui/tab",
  stylesheet: "@aio-ui/tab/Tab.css",
  export: "TabBuilder",
}));

components.register("form" as any, (): iComponentManifest => ({
  path: "@aio-ui/form",
  stylesheet: "@aio-ui/form/Form.css",
  export: "FormBuilder",
  modules: [
    ...FORM_ADAPTER_MANIFEST,
    { id: "message", path: "@aio-ui/message", export: "messageFormAdapter" },
  ],
}));

components.register("input" as any, (): iComponentManifest => ({
  path: "@aio-ui/input",
  stylesheet: "@aio-ui/input/Input.css",
  export: "InputBuilder",
  modules: [
    ...INPUT_MODULE_MANIFEST,
  ],
}));
