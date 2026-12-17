/**
 * @file CDN bridge for `@aio-ui` in the Apps Script build.
 *
 * The deployed `HtmlOutput` loads `aio-ui.min.js` from jsDelivr, which exposes
 * every package symbol as a flat key on the `AioUI` global. The `gas` Vite
 * build aliases each bare `@aio-ui/<pkg>` specifier to this module (see
 * `vite.config.ts`), so the emitted client scripts stay small and the browser
 * caches one shared bundle instead of receiving the packages inlined into
 * every page payload.
 *
 * Contract: the CDN `<script>` must run before the client scripts, see
 * `src-server/template/index.html`. `dev` builds never resolve this file, they
 * use the real packages from `node_modules`.
 */

const host = /** @type {any} */ (globalThis).AioUI;

if (!host) {
  throw new Error("AioUI is not loaded — include aio-ui.min.js before the client scripts.");
}

export const AccordionBuilder = host.AccordionBuilder;
export const CodeBlockBuilder = host.CodeBlockBuilder;
export const InputBuilder = host.InputBuilder;
export const InputAttributeBuilder = host.InputAttributeBuilder;
export const INPUT_MODULE_DEFINITIONS = host.INPUT_MODULE_DEFINITIONS;
export const FormBuilder = host.FormBuilder;
export const FORM_ADAPTER_DEFINITIONS = host.FORM_ADAPTER_DEFINITIONS;
export const ModuleLoader = host.ModuleLoader;
export const ModalBuilder = host.ModalBuilder;
export const HeaderBuilder = host.HeaderBuilder;
export const TabBuilder = host.TabBuilder;
export const MessageBuilder = host.MessageBuilder;
export const messageFormAdapter = host.messageFormAdapter;
export const idAddressFormAdapter = host.idAddressFormAdapter;
export const IdAddressBuilder = host.IdAddressBuilder;
