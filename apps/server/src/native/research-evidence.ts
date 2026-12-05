export interface ResearchParagraph { text: string; sourceIds: number[] }
/** Syntax/provenance validation only: a valid ID does not prove it supports a claim. */
export function evidenceParagraphs(markdown = ''): ResearchParagraph[] {
  return markdown.split(/\n\s*\n/).filter(text => text.trim()).map(text => ({
    text: text.replace(/\[\d+\]/g, '').trim(),
    sourceIds: [...new Set([...text.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1])))],
  }));
}
export function validateResearchEvidence(groups: Array<{ name: string; paragraphs: ResearchParagraph[]; requireCitation: boolean }>, sourceIds: number[]): void {
  const available = new Set(sourceIds), unknown = new Set<number>();
  const missing: string[] = [], badLocations: string[] = [];
  for (const group of groups) {
    if (group.paragraphs.length > 60) throw new Error('Too many research paragraphs in ' + group.name);
    for (const [index, paragraph] of group.paragraphs.entries()) {
      const location = `${group.name} paragraph ${index + 1}`;
      const preview = paragraph.text.replace(/\s+/g, ' ').slice(0, 100);
      if (group.requireCitation && !paragraph.sourceIds.length) missing.push(`${location} (“${preview}”)`);
      const invalid = paragraph.sourceIds.filter(id => !available.has(id));
      if (invalid.length) { invalid.forEach(id => unknown.add(id)); badLocations.push(`${location}: ${invalid.map(id => `[${id}]`).join(', ')}`); }
    }
  }
  const errors: string[] = [];
  if (unknown.size) errors.push(`Unknown evidence source: ${[...unknown].map(id => `[${id}]`).join(', ')}. Available source IDs: ${sourceIds.map(id => `[${id}]`).join(', ') || '(none)'}. Locations: ${badLocations.join('; ')}. Use only existing IDs that actually support the claim; never invent or renumber references.`);
  if (missing.length) errors.push(`Missing evidence citations: ${missing.join('; ')}. Each findings paragraph requires its own supporting source citation. If it is a provisional assumption, move it to ## assumptions; if it is an original design suggestion, move it to ## design_implications. Keep unsupported factual claims marked unverified in ## limitations rather than presenting them as findings. Do not guess citations, copy unrelated references, or discard content just to pass validation. Moving prose to another section does not verify it.`);
  if (errors.length) throw new Error(errors.join('\n'));
}
