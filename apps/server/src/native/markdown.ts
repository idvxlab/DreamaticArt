/** Markdown handoff grammar. Heading recognition is disabled inside fenced code. */
export function sections(source: string, level: number): Map<string, string> {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const starts: Array<{ key: string; at: number }> = []; let fence = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!, code = /^\s*(`{3,}|~{3,})/.exec(line);
    if (code) { if (!fence) fence = code[1]![0]!; else if (fence === code[1]![0]) fence = ''; continue; }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match && match[1]!.length === level) starts.push({ key: match[2]!.trim(), at: i });
  }
  if (fence) throw new Error('Unclosed Markdown code fence');
  const result = new Map<string, string>();
  starts.forEach((entry, i) => { if (result.has(entry.key)) throw new Error('Duplicate Markdown heading: ' + entry.key); result.set(entry.key, lines.slice(entry.at + 1, starts[i + 1]?.at ?? lines.length).join('\n').trim()); });
  return result;
}
export function field(fields: Map<string, string>, key: string): string {
  const value = fields.get(key)?.trim(); if (!value) throw new Error('Missing Markdown section: ' + key); return value;
}
export const bullets = (text = '') => text.split('\n').map(line => /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line)?.[1]?.trim()).filter((v): v is string => Boolean(v));
export function actionDocument(text: string): { name: string; fields: Map<string, string> } {
  text = text.trim();
  const wrapped = /^```(?:markdown|md)?\s*\n([\s\S]*)\n```$/.exec(text);
  if (wrapped) text = wrapped[1]!.trim();
  const heading = /^#\s+([a-z_]+)\s*$/m.exec(text);
  if (!heading || text.slice(0, heading.index).trim()) throw new Error('Start Markdown with # action_name');
  if (sections(text, 1).size !== 1) throw new Error('Return exactly one Markdown action');
  return { name: heading[1]!, fields: sections(text, 2) };
}
export const section = (name: string, text: string, level = 2) => `${'#'.repeat(level)} ${name}\n\n${text}\n\n`;
export const list = (values: string[]) => values.map(value => '- ' + value).join('\n');
/** Also used to render canonical plans for the next model turn. Never emits JSON. */
export function actionMarkdown(action: any): string {
  let result = '# ' + action.action + '\n\n';
  for (const key of ['title', 'query', 'summary', 'prediction', 'method', 'boundary']) if (action[key]) result += section(key, action[key]);
  for (const key of ['requirements', 'deliverables', 'assumptions', 'limitations']) if (action[key]) result += section(key, list(action[key]));
  if (action.questions) for (const q of action.questions) result += section('question: ' + q.id, section('text', q.question, 3) + (q.options ?? []).map((o: any) => section('option: ' + o.label, o.description, 3)).join(''));
  if (action.findings) result += section('findings', action.findings.map((f: any) => `${f.text} ${f.sourceIds.map((id: number) => `[${id}]`).join(' ')}`).join('\n\n'));
  if (action.excludedSources) result += section('excludedSources', action.excludedSources.map((s: any) => `- [${s.id}] ${s.reason}`).join('\n'));
  if (action.review) { result += section('dimension', action.review.dimension); for (const item of action.review.items) result += section('check: ' + item.id, section('score', String(item.score), 3) + section('evidence', item.evidence, 3)); }
  if (action.plan) {
    result += section('scope', action.plan.scope);
    for (const d of action.plan.decisions) result += section('decision: ' + d.id, d.rationale);
    for (const n of action.plan.nodes) {
      let body = section('kind', n.kind, 3) + section('requirements', list(n.requirementIds), 3) + section('decisions', list(n.decisionIds), 3);
      body += section('depends', list(action.plan.edges.filter((e: any) => e.to === n.id).map((e: any) => e.from)), 3);
      for (const [key, value] of Object.entries(n.contentSpec)) body += section(key, String(value), 3);
      result += section('artifact: ' + n.id, body);
    }
  }
  return result;
}
