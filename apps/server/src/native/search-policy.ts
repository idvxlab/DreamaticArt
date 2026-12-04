export function normalizedQuery(query: string): string { return query.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
/** Conservative token-set comparison; failed searches are deliberately not cached. */
export function similarQuery(left: string, right: string): boolean {
  const a = normalizedQuery(left), b = normalizedQuery(right);
  if (a === b) return true;
  // Dates, dimensions and numbered standards may represent a different research question.
  if ((a.match(/\d+/g) ?? []).join(',') !== (b.match(/\d+/g) ?? []).join(',')) return false;
  const x = new Set(a.split(' ')), y = new Set(b.split(' '));
  if (x.size < 5 || y.size < 5) return false;
  const common = [...x].filter(token => y.has(token)).length;
  return common / (x.size + y.size - common) >= 0.75;
}
