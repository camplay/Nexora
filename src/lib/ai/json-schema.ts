import { z } from "zod";

/**
 * Helpers for asking Claude for JSON that matches one of our Zod schemas.
 *
 * Claude's structured outputs accept a subset of JSON Schema: every object needs
 * `additionalProperties: false` and all its keys listed in `required`, and length or
 * number limits are not allowed. So we send a stripped copy, keep the original, and
 * after the answer arrives we trim anything too long before the normal Zod check.
 */

export type JsonSchema = Record<string, unknown>;

const DROP = new Set(["$schema", "default", "maxLength", "minLength", "maxItems", "minItems", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "pattern", "format"]);

/** The JSON Schema of a Zod schema, as it reads input (so defaults stay optional in Zod). */
export function zodToJsonSchema(schema: z.ZodType): JsonSchema {
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
}

/** A copy of `schema` that Claude's structured outputs accept. */
export function toStrictSchema(schema: JsonSchema): JsonSchema {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const out: JsonSchema = {};
    for (const [k, v] of Object.entries(node as JsonSchema)) {
      if (DROP.has(k)) continue;
      if (k === "properties" && v && typeof v === "object") {
        out.properties = Object.fromEntries(Object.entries(v as JsonSchema).map(([pk, pv]) => [pk, walk(pv)]));
      } else {
        out[k] = walk(v);
      }
    }
    if (out.type === "object" || out.properties) {
      out.type = "object";
      out.properties ??= {};
      out.required = Object.keys(out.properties as JsonSchema);
      out.additionalProperties = false;
    }
    return out;
  };
  return walk(schema) as JsonSchema;
}

/** Trims strings and lists that are longer than the original schema allows. */
export function clampToSchema(value: unknown, schema: JsonSchema | undefined): unknown {
  if (!schema) return value;
  if (Array.isArray(schema.anyOf)) {
    // Pick the branch whose "type" constant matches, if any; otherwise leave it alone.
    for (const branch of schema.anyOf as JsonSchema[]) {
      const props = branch.properties as Record<string, JsonSchema> | undefined;
      const typeConst = props?.type?.const;
      if (value && typeof value === "object" && typeConst !== undefined && (value as Record<string, unknown>).type === typeConst) {
        return clampToSchema(value, branch);
      }
    }
    return value;
  }
  if (typeof value === "string" && typeof schema.maxLength === "number" && value.length > schema.maxLength) {
    return trimToLength(value, schema.maxLength);
  }
  if (Array.isArray(value)) {
    const max = typeof schema.maxItems === "number" ? schema.maxItems : value.length;
    return value.slice(0, max).map((v) => clampToSchema(v, schema.items as JsonSchema | undefined));
  }
  if (value && typeof value === "object" && schema.properties) {
    const props = schema.properties as Record<string, JsonSchema>;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, clampToSchema(v, props[k])]));
  }
  return value;
}

/** Cuts text at a word boundary so it fits, without a dangling half word. */
export function trimToLength(value: string, max: number) {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, "");
}
