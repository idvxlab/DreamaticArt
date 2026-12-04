import { sections, field } from './markdown.js';
import type { Review } from './contracts.js';
/** Tolerate unambiguous Markdown scalar layout without modifying prose/code blocks. */
export function parseMarkdownReviews(text: string, planHash: string | undefined): Review[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n'), normalized: string[] = [];
  const starts: number[] = []; let fence = '';
  for (const line of lines) {
    const code = /^\s*(`{3,}|~{3,})/.exec(line);
    if (code) { if (!fence) fence = code[1]![0]!; else if (fence === code[1]![0]) fence = ''; normalized.push(line); continue; }
    const inline = !fence ? /^(##\s+dimension|###\s+(?:score|evidence))\s*[:：]\s*(.*)$/.exec(line) : null;
    const emitted = inline ? [inline[1]!, inline[2]!] : [line];
    if (!fence && /^##\s+dimension\s*$/.test(emitted[0]!)) starts.push(normalized.length);
    normalized.push(...emitted);
  }
  if (fence) throw new Error('Unclosed Markdown code fence');
  if (!starts.length) throw new Error('Missing review dimension. Use ## dimension: breadth (or depth/detail), then ## check: ID.');
  const reviews = starts.map((at, index) => {
    const fields = sections(normalized.slice(at, starts[index + 1] ?? normalized.length).join('\n'), 2);
    const dimension = field(fields, 'dimension').trim();
    if (!['breadth', 'depth', 'detail'].includes(dimension)) throw new Error('Unknown review dimension: ' + dimension);
    return { planHash: planHash ?? '', dimension: dimension as Review['dimension'], items: [...fields].filter(([key]) => key.startsWith('check:')).map(([key, body]) => {
      const child = sections(body, 3);
      return { id: key.slice(6).trim(), score: Number(field(child, 'score')) as 0 | 0.5 | 1, evidence: field(child, 'evidence') };
    }) };
  });
  if (new Set(reviews.map(r => r.dimension)).size !== reviews.length) throw new Error('Duplicate review dimension; submit each dimension only once.');
  return reviews;
}
