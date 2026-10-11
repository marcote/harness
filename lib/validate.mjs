// ponytail: JSON Schema subset (type, required, properties, additionalProperties, enum, const,
// items, minItems, minLength, pattern, anyOf, and $ref to a local #/$defs/<name>). No formats or numeric bounds.

const esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}

const typeOk = (want, got) => want === got || (want === 'number' && got === 'integer');

// Returns [{pointer, message}]; empty means valid. pointer is an RFC 6901 JSON Pointer.
export function validate(schema, value, pointer = '', root = schema) {
  if (schema.$ref) {
    const name = /^#\/\$defs\/(.+)$/.exec(schema.$ref)?.[1];
    if (!name || !root.$defs?.[name]) throw new Error(`unresolved $ref ${schema.$ref}`);
    return validate(root.$defs[name], value, pointer, root);
  }
  const errs = [];
  const err = (message, p = pointer) => errs.push({ pointer: p, message });
  const t = typeOf(value);

  if (schema.type !== undefined) {
    const types = [].concat(schema.type);
    if (!types.some((w) => typeOk(w, t))) {
      err(`expected type ${types.join(' or ')}, got ${t}`);
      return errs;
    }
  }
  if ('const' in schema && JSON.stringify(schema.const) !== JSON.stringify(value)) err(`must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) err(`must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);

  if (t === 'string') {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) err(`must have at least ${schema.minLength} characters`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) err(`must match pattern ${schema.pattern}`);
  }

  if (t === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) err(`must have at least ${schema.minItems} items`);
    if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items, v, `${pointer}/${i}`, root)));
  }

  if (t === 'object') {
    for (const k of schema.required ?? []) if (!(k in value)) err(`missing required property ${k}`);
    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(value)) {
      const p = `${pointer}/${esc(k)}`;
      if (k in props) errs.push(...validate(props[k], v, p, root));
      else if (schema.additionalProperties === false) err(`unknown property ${k}; allowed: ${Object.keys(props).join(", ")}`, p);
      else if (typeof schema.additionalProperties === 'object') errs.push(...validate(schema.additionalProperties, v, p, root));
    }
  }

  if (schema.anyOf && !schema.anyOf.some((s) => validate(s, value, pointer, root).length === 0)) {
    err(`must match at least one of ${schema.anyOf.length} anyOf branches`);
  }
  return errs;
}
