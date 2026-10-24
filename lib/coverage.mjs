// L12: dictation and answer sentences that no source cites and no coverage label covers.
import { split } from './ste.mjs';

// NFC so composed and decomposed accents match; case and whitespace folded.
export const norm = (s) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// Sentences of free text; ¿ and ¡ stay attached to the sentence they open. Fragments of 3 chars or less are noise.
export const sentences = (text) => split(text).filter((s) => s.length > 3);

// The sentences of one uncited source, the dictation or an answer id. intent.json is append-only, so at (from 1) names one sentence for good.
export const sourceSentences = (intent, from) => sentences(from === 'dictation' ? intent.dictation : intent.rounds.flatMap((r) => r.questions).find((q) => q.id === from)?.answer ?? '');

export function uncited(intent, spec) {
  const items = [spec.goal, ...(spec.decisions ?? []), ...(spec.requirements ?? []), ...(spec.out_of_scope ?? []), ...(spec.outcomes ?? [])];
  // R15: an assumption cites the answer that holds its risk and signal.
  const quotes = items.map((x) => x.source?.quote).filter(Boolean).map(norm);
  const cited = new Set([...items, ...(spec.assumptions ?? [])].map((x) => x.source?.answer).concat(...(spec.requirements ?? []).flatMap((r) => [r.cut_by, r.amended_by])).filter(Boolean));
  const labeled = new Set((spec.coverage ?? []).map((c) => norm(c.sentence)));
  const texts = [['dictation', intent.dictation], ...intent.rounds.flatMap((r) => r.questions.filter((q) => q.answer !== undefined).map((q) => [q.id, q.answer]))];
  const out = [];
  for (const [from, text] of texts) {
    if (cited.has(from)) continue;
    // ponytail: substring match either way, so a quote shorter than the sentence cites it. Ceiling: a 1-word quote cites many sentences.
    for (const sentence of sentences(text)) {
      const n = norm(sentence);
      if (!quotes.some((q) => n.includes(q) || q.includes(n)) && !labeled.has(n)) out.push({ from, sentence });
    }
  }
  return out;
}

// L12 and harness coverage uncited: plan-phase answers are covered by the plan, not the spec.
export const specUncited = (intent, spec) => uncited({ ...intent, rounds: intent.rounds.map((r) => ({ ...r, questions: r.questions.filter((q) => q.phase !== 'plan') })) }, spec);
