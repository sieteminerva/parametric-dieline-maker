/**
 * Home form schema derived from `pack.list.json`.
 *
 * The catalogue is the single source of choices: categories, models and flap types all
 * come from it, and a model's own `defaultValue` decides which dimension overrides the
 * form offers. Visibility rides the form's cascade engine — picking a category mounts
 * that category's model list, picking a model mounts only the fields it actually has.
 */
import packs from "./pack.list.json";

interface iPack {
  label: string;
  value: string;
  category: string;
  defaultValue: Record<string, number | undefined>;
  flaps?: Array<{ name: string; }>;
}

type iField = {
  content: Record<string, any>;
  config?: Record<string, any>;
  condition?: Record<string, any>;
};

const catalogue = packs as iPack[];
const categories = [...new Set(catalogue.map((item) => item.category))];
const flapTypes = [...new Set(catalogue.flatMap((item) => (item.flaps || []).map((flap) => flap.name)))];
const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** The model record the visitor currently has mounted, or undefined before a category is picked. */
const picked = (values: Record<string, any>): iPack | undefined => {
  const key = Object.keys(values).find((name) => name.startsWith("model-"));
  const value = key ? values[key] : "";
  if (value) return catalogue.find((item) => item.value === String(value));
  return catalogue.find((item) => item.category === values.category);
};

/** Row field: a schema entry with its blocks split the way `@aio-ui/form` expects. */
const field = (content: Record<string, any>, config: Record<string, any> = {}, condition?: Record<string, any>): iField =>
  condition ? { content, config, condition } : { content, config };

const hasDefault = (key: string) => ({
  when: (_value: any, values: Record<string, any>) => picked(values)?.defaultValue[key] !== undefined,
});

const hasFlaps = {
  when: (_value: any, values: Record<string, any>) => Boolean(picked(values)?.flaps?.length),
};

export const formFields: iField[] = [
  field(
    {
      type: "dropdown",
      id: "category",
      name: "category",
      label: "Category",
      options: categories.map((value) => ({ label: value, value })),
    },
    { required: true },
  ),
  ...categories.map((category) => {
    const models = catalogue.filter((item) => item.category === category);
    const id = `model-${slug(category)}`;
    return field(
      {
        type: "dropdown",
        id,
        name: id,
        label: "Model",
        value: models[0]?.value ?? "",
        options: models.map((item) => ({ label: item.label, value: item.value })),
      },
      { required: true },
      // `when` reads the collected control values: the dropdown's root element also carries
      // the field id, so a `field:` lookup can hit that div instead of the named input.
      { when: (_value: any, values: Record<string, any>) => values.category === category },
    );
  }),
  field({ type: "number", id: "width", label: "Width (mm)" }, { required: true, min: 1 }),
  field({ type: "number", id: "height", label: "Height (mm)" }, { required: true, min: 1 }),
  field({ type: "number", id: "depth", label: "Depth (mm)" }, { min: 1 }, hasDefault("depth")),
  field({ type: "number", id: "thickness", label: "Thickness (mm)" }, { min: 0, step: 0.1 }, hasDefault("thickness")),
  field({ type: "number", id: "radius", label: "Corner radius" }, { min: 0, step: 0.1 }, hasDefault("radius")),
  field(
    {
      type: "dropdown",
      id: "flap",
      name: "flap",
      label: "Flap type",
      value: "",
      options: [
        { label: "Model default", value: "" },
        ...flapTypes.map((name) => ({ label: name, value: name })),
      ],
    },
    {},
    hasFlaps,
  ),
];
