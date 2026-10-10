// Simplified Technical English checks (L5, L6, L7). Pure string functions, return arrays of findings.
// ponytail: word lists and regexes, English only (A1). Ceiling: no grammar parse, so passive voice misses irregular verbs.
// Upgrade: swap in a POS tagger only if retro shows missed passives.

const VAGUE = ['fast', 'quick', 'quickly', 'robust', 'properly', 'gracefully', 'appropriate', 'scalable', 'efficient', 'as needed', 'etc', 'easy', 'flexible', 'reasonable', 'sufficient'];
const MODALS = ['should', 'may', 'might', 'could'];
const PASSIVE = /\b(?:is|are|was|were|be|been|being)\s+(?:\w+ed|written|made|done|run|shown|given|taken|known|seen|built|kept|set|sent|stored|read|chosen|found|held|left|put)\b/i;

// Quoted terms are exempt: blank out "..." “...” «...» `...` spans (keeps offsets irrelevant, we only match words).
export const unquote = (t) => t.replace(/"[^"]*"|“[^”]*”|«[^»]*»|`[^`]*`/g, ' ');

// A word is exempt when it is a part of a hyphenated compound: no \w or - on either side.
const words = (list, flags = 'gi') => new RegExp(`(?<![\\w-])(?:${list.join('|')})(?![\\w-])`, flags);

export const find = (text, list) => [...unquote(text).matchAll(words(list))].map((m) => m[0].toLowerCase());

// Vague word counts as a defect only when the text has no number.
export const vague = (text) => (/\d/.test(text) ? [] : find(text, VAGUE));
export const weakModal = (text) => find(text, MODALS);

export const split = (text) => text.split(/(?<=[.?!])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

// L5 warnings: more than 25 words, more than 1 sentence, passive voice.
export function sentenceWarnings(text) {
  const w = [];
  const ss = split(text);
  if (ss.length > 1) w.push(`${ss.length} sentences, max 1 per field`);
  for (const s of ss) if (s.split(/\s+/).length > 25) w.push(`sentence over 25 words: ${s.slice(0, 40)}...`);
  const p = unquote(text).match(PASSIVE);
  if (p) w.push(`passive voice: ${p[0]}`);
  return w;
}
