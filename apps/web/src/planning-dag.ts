import type { PlanningGraph } from '@dreamatic/project-data';
export function layoutPlanningGraph(graph: PlanningGraph) {
  if (graph.nodes.length > 200 || graph.edges.length > 2000) throw new Error('Graph exceeds display limits');
  const ids = new Set(graph.nodes.map(n => n.id));
  if (ids.size !== graph.nodes.length) throw new Error('Duplicate graph node');
  const incoming = new Map(graph.nodes.map(n => [n.id, 0]));
  const ranks = new Map(graph.nodes.map(n => [n.id, 0]));
  for (const e of graph.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new Error('Dangling graph edge');
    incoming.set(e.to, incoming.get(e.to)! + 1);
  }
  const queue = [...incoming].filter(([, count]) => !count).map(([id]) => id).sort(); let visited = 0;
  while (queue.length) {
    const id = queue.shift()!; visited++;
    for (const edge of graph.edges.filter(e => e.from === id)) {
      ranks.set(edge.to, Math.max(ranks.get(edge.to)!, ranks.get(id)! + 1));
      incoming.set(edge.to, incoming.get(edge.to)! - 1);
      if (!incoming.get(edge.to)) { queue.push(edge.to); queue.sort(); }
    }
  }
  if (visited !== graph.nodes.length) throw new Error('Cyclic graph');
  const rows = new Map<number, number>();
  const nodes = [...graph.nodes].sort((a, b) => a.id.localeCompare(b.id)).map(node => {
    const rank = ranks.get(node.id)!, row = rows.get(rank) ?? 0; rows.set(rank, row + 1);
    return { ...node, x: 24 + rank * 280, y: 24 + row * 130 };
  });
  return { nodes, width: Math.max(440, ...nodes.map(n => n.x + 248)), height: Math.max(180, ...nodes.map(n => n.y + 124)) };
}
