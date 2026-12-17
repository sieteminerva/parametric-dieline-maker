import type { iComponentAssetMaps } from "@aio-ui/core";

/**
 * Loader map for the component registry.
 *
 * Written as explicit entries because Vite needs static specifiers to create chunks —
 * a computed `import(c.path)` would silently produce nothing. Sub-module specifiers
 * (form adapters, input sub-modules) are listed beside the roots they belong to.
 */
export const componentAssets: iComponentAssetMaps = {
  modules: {
    "@aio-ui/form": () => import("@aio-ui/form"),
    "@aio-ui/form/FormMessages": () => import("@aio-ui/form/FormMessages"),
    "@aio-ui/form/calculation-adapter": () => import("@aio-ui/form/calculation-adapter"),
    "@aio-ui/form/cascade-adapter": () => import("@aio-ui/form/cascade-adapter"),
    "@aio-ui/form/multistep-adapter": () => import("@aio-ui/form/multistep-adapter"),
    "@aio-ui/form/validation-adapter": () => import("@aio-ui/form/validation-adapter"),
    "@aio-ui/input": () => import("@aio-ui/input"),
    "@aio-ui/input/controls": () => import("@aio-ui/input/controls"),
    "@aio-ui/input/dropdown": () => import("@aio-ui/input/dropdown"),
    "@aio-ui/input/file-uploader": () => import("@aio-ui/input/file-uploader"),
    "@aio-ui/input/picker": () => import("@aio-ui/input/picker"),
    "@aio-ui/message": () => import("@aio-ui/message"),
    "@aio-ui/tab": () => import("@aio-ui/tab"),
  },
  styles: {
    "@aio-ui/form/Form.css": () => import("@aio-ui/form/Form.css?inline"),
    "@aio-ui/input/Dropdown.css": () => import("@aio-ui/input/Dropdown.css?inline"),
    "@aio-ui/input/FileUploader.css": () => import("@aio-ui/input/FileUploader.css?inline"),
    "@aio-ui/input/Input.css": () => import("@aio-ui/input/Input.css?inline"),
    "@aio-ui/input/InputControls.css": () => import("@aio-ui/input/InputControls.css?inline"),
    "@aio-ui/input/InputPicker.css": () => import("@aio-ui/input/InputPicker.css?inline"),
    "@aio-ui/message/Message.css": () => import("@aio-ui/message/Message.css?inline"),
    "@aio-ui/tab/Tab.css": () => import("@aio-ui/tab/Tab.css?inline"),
  },
};
