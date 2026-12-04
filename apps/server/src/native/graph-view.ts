import type { PlanningGraph } from '@dreamatic/project-data';
import type { TaskSnapshot } from './contracts.js';
/** Only fields explicitly intended for project overview are published. */
export function planningGraph(state: TaskSnapshot): PlanningGraph {
  const plan = state.plan;
  return {
    projectId: state.projectId, taskId: state.taskId, revision: state.planRevision, phase: state.phase,
    frozen: Boolean(state.planHash && state.frozenPlanHash === state.planHash),
    nodes: plan ? [
      ...plan.decisions.map(d => ({ id: 'decision:' + d.id, sourceId: d.id, kind: 'decision' as const, title: d.id, description: d.rationale.slice(0, 1200), requirements: [], status: 'planned', deliverable: false })),
      ...plan.nodes.map(n => ({ id: 'artifact:' + n.id, sourceId: n.id, kind: n.kind, title: String(n.contentSpec.title ?? n.id).slice(0, 200), description: (n.kind === 'document' ? '设计说明文档' : n.kind === 'showcase' ? '方案在线展示' : n.kind === 'video' ? '演示视频' : '设计图像'), requirements: n.requirementIds, status: state.build?.[n.id]?.status ?? 'planned', deliverable: n.deliverable })),
    ] : [],
    edges: plan ? [
      ...plan.nodes.flatMap(n => n.decisionIds.map(id => ({ from: 'decision:' + id, to: 'artifact:' + n.id, kind: 'reasoning' as const, label: 'Design rationale' }))),
      ...plan.edges.map(e => ({ from: 'artifact:' + e.from, to: 'artifact:' + e.to, kind: 'dependency' as const, label: `${e.output} → ${e.input}` })),
    ] : [],
  };
}
