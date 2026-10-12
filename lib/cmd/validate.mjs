// harness validate <path> [--prefix <p>]
// Checks an agent file against the schema of the role its name gives; with --prefix, each reviewer id must start with it.
import { basename } from 'node:path';
import { readJson } from '../io.mjs';
import { validate } from '../validate.mjs';
import { ROLE, SCHEMA } from './record.mjs';

const usage = (msg) => Object.assign(new Error(`${msg}; usage: harness validate <path> [--prefix <p>]`), { exit: 2 });

export function run(args) {
  const [path, flag, prefix] = args;
  if (!path || args.length > 3 || (args.length > 1 && (flag !== '--prefix' || !prefix))) throw usage('bad arguments');
  const name = basename(path);
  const m = ROLE.exec(name);
  const role = m?.[1] ?? m?.[2];
  if (!role) throw usage(`${name} has no agent role in its name`);
  let data;
  try { data = readJson(path); } catch (e) { throw usage(`cannot read ${name}: ${e.message}`); }
  const errs = validate(readJson(new URL(`../../schemas/${SCHEMA[role]}.schema.json`, import.meta.url)), data)
    .map((x) => `${x.pointer || '/'} ${x.message}`);
  if (!errs.length && prefix) {
    const ids = [...data.issues ?? [], ...Object.values(data.spec ?? {}).flat(), ...data.concern_verdicts ?? []].map((x) => x.id);
    errs.push(...ids.filter((id) => !id.startsWith(prefix)).map((id) => `id ${id} does not start with ${prefix}`));
  }
  if (errs.length) throw usage(`${name} is invalid: ${errs.join('; ')}`);
  return { valid: true, file: name };
}
