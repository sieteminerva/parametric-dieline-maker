/**
 * Home page controller.
 *
 * Owns the single data door of the page: the form's `formSubmit` event becomes one
 * `ctx.http.get` call to the Apps Script gateway (`VITE_DEPLOYMENT_URL`), and the
 * response envelope fills the three preview panels — image, info, raw geometry.
 *
 * The catalogue is read from `pack.list.json` so picking a model can prefill the
 * model's own defaults; the server still merges the same defaults when a field is
 * left out (hidden by cascade → not submitted).
 */
import type { iHttpPort, iPageContext, iPageReadyContext } from "@aio-ui/core";
import packs from "./pack.list.json";

interface iPack {
  value: string;
  category: string;
  defaultValue: Record<string, number | undefined>;
}

interface iGenerateData {
  model: string;
  category: string;
  config: Record<string, number>;
  info: { dimmension: { width: number; height: number; }; material: number; cost: number; };
  image: string;
  geometry?: unknown;
}

interface iEnvelope {
  success: boolean;
  message: string;
  data: iGenerateData;
}

const catalogue = packs as iPack[];

/** Form field id → `pack.list.json` default key. */
const DEFAULTS: Record<string, string> = {
  width: "width",
  height: "height",
  depth: "depth",
  thickness: "thickness",
  radius: "radius",
};

/** Empty form values are omitted so the server falls back to catalogue defaults. */
const valueOf = (data: Record<string, any>, key: string): any => {
  const value = data[key];
  return value === undefined || value === null || value === "" ? undefined : value;
};

export class HomeController {
  readonly #http: iHttpPort;

  constructor (_config: unknown, context: iPageContext) {
    this.#http = context.http;
  }

  onReady({ blocks }: iPageReadyContext): void {
    const form = blocks.get("form-parametric-dieline") as HTMLFormElement | null;
    const preview = blocks.get("preview");
    if (!form || !preview) return;

    // Cascade mounts the model field when a category is selected. Once it exists, the
    // model's own defaults prefill the dimension fields so the server receives real values.
    form.addEventListener("change", (event) => {
      const name = (event.target as HTMLInputElement | null)?.name ?? "";
      if (name === "category" || name.startsWith("model-")) this.#applyDefaults(form);
    });

    form.addEventListener("formSubmit", (event) => {
      void this.#submit(form, preview, event as CustomEvent);
    });
  }

  /** Prefills the mounted dimension fields from the selected model's `defaultValue`. */
  #applyDefaults(form: HTMLFormElement): void {
    const modelInput = form.querySelector<HTMLInputElement>('input[name^="model-"]');
    const category = form.querySelector<HTMLInputElement>('[name="category"]')?.value ?? "";
    const model = modelInput?.value ?? "";
    const item =
      catalogue.find((entry) => entry.value === model) ??
      catalogue.find((entry) => entry.category === category);
    if (!item) return;

    if (modelInput && !modelInput.value) modelInput.value = item.value;
    for (const [id, key] of Object.entries(DEFAULTS)) {
      const control = form.querySelector<HTMLInputElement>(`[name="${id}"]`);
      const value = item.defaultValue[key];
      if (control && value !== undefined) control.value = String(value);
    }
  }

  /** Sends one generate request and paints the result into the preview tabs. */
  async #submit(form: HTMLFormElement, preview: HTMLElement, event: CustomEvent): Promise<void> {
    const detail = event.detail as {
      data: Record<string, any>;
      complete: (success: boolean, message?: unknown, reset?: boolean) => void;
    };
    const data = detail.data ?? {};
    const modelKey = Object.keys(data).find((key) => key.startsWith("model-"));
    const query: Record<string, any> = {
      action: "generate",
      type: modelKey ? valueOf(data, modelKey) : undefined,
      width: valueOf(data, "width"),
      height: valueOf(data, "height"),
      depth: valueOf(data, "depth"),
      thickness: valueOf(data, "thickness"),
      corner: valueOf(data, "radius"),
      flapModel: valueOf(data, "flap"),
      raw: "1",
    };

    try {
      const envelope = (await this.#http.get(query)) as iEnvelope;
      const result = envelope.data;
      const panels = this.#panels(preview);
      this.#paintDieline(panels[0], query, result.image);
      this.#paintJson(panels[1], {
        model: result.model,
        category: result.category,
        config: result.config,
        info: result.info,
      });
      this.#paintJson(panels[2], result.geometry ?? { message: "No geometry returned." });
      detail.complete(true, { message: envelope.message });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#paintText(this.#panels(preview)[0], `Generation failed: ${message}`);
      detail.complete(false, { message });
    }
  }

  /** The tab's panel elements, one per menu entry. */
  #panels(preview: HTMLElement): HTMLElement[] {
    return Array.from(preview.querySelectorAll<HTMLElement>(".body > .panel"));
  }

  /**
   * Paint the server's data URI as an `<img>`. Legacy raw SVG is wrapped as a data URI.
   */
  #paintDieline(panel: HTMLElement | undefined, query: Record<string, any>, image: string): void {
    function composeFilename(query: Record<string, any>, image: string) {
      const unit = "mm";
      const depth = query.depth ? query.depth + unit : "";
      const width = query.width ? query.width + unit : "";
      const height = query.height ? query.height + unit : "";
      const mime = /^data:(image\/[^;,]+)/i.exec(image)?.[1].toLowerCase();
      const extension = mime
        ? ({
          "image/png": "png",
          "image/jpeg": "jpg",
          "image/webp": "webp",
          "image/svg+xml": "svg",
        } as Record<string, string>)[mime] || "img"
        : "svg";
      return `${query.type}_${width}X${height}X${depth}_(Generated_using_AIO_Tech_PDM).${extension}`;
    }
    function createDownloadButton(filename: string, url: string) {
      const icon = document.createElement("i");
      icon.className = "download icon";

      const link = document.createElement("a");
      link.className = "download link";
      link.textContent = "Download";
      link.prepend(icon);
      link.href = url;
      link.download = filename;

      return link;
    }
    if (!panel) return;
    panel.replaceChildren();
    const holder = document.createElement("div");
    holder.className = "dieline";
    const trimmed = String(image ?? "").trim();
    if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(trimmed)) {
      this.#paintText(panel, `Generation returned an unsupported image format: ${trimmed.slice(0, 80)}`);
      return;
    }
    const img = document.createElement("img");
    img.alt = "Dieline preview";
    const src = trimmed.replace(/,\\s+/, ",");
    img.src = src;
    holder.append(img, createDownloadButton(composeFilename(query, src), src));
    panel.append(holder);
    panel.dataset.loaded = "true";
  }

  #paintJson(panel: HTMLElement | undefined, payload: unknown): void {
    if (!panel) return;
    panel.replaceChildren();
    const pre = document.createElement("pre");
    pre.className = "dieline-json";
    pre.textContent = JSON.stringify(payload, null, 2);
    panel.append(pre);
    panel.dataset.loaded = "true";
  }

  #paintText(panel: HTMLElement | undefined, text: string): void {
    if (!panel) return;
    panel.replaceChildren();
    const note = document.createElement("p");
    note.className = "dieline-error";
    note.textContent = text;
    panel.append(note);
    panel.dataset.loaded = "true";
  }
}
