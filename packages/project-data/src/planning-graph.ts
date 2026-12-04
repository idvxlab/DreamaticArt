/** Public read-only display projection; no execution logic. */
export interface PlanningGraph {
  projectId: string; taskId: string; revision: number; phase: string; frozen: boolean;
  nodes: Array<{ id: string; sourceId: string; kind: 'decision' | 'document' | 'image' | 'video' | 'showcase'; title: string; description: string; requirements: string[]; status: string; deliverable: boolean }>;
  edges: Array<{ from: string; to: string; kind: 'reasoning' | 'dependency'; label: string }>;
}
