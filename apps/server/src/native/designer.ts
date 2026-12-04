import { parseMarkdownReviews } from './review-markdown.js';
import { validateVideoPlan, videoPlanningContext } from './video.js';
import { planningGaps, planningStatus, finishPlanningWait, type PlanningStatus } from './planning-progress.js';
import { actionDocument, actionMarkdown, sections, field, bullets, section, list } from './markdown.js';
import { randomUUID } from 'node:crypto';
import type { Contract, Plan, Review, TaskSnapshot } from './contracts.js';
import { replacePlan, recordReview, finalizePlan } from './plan-actions.js';
import { hash } from './validation.js';
import { requestModel, type ModelReply } from './model-client.js';
import { researcherConfig } from './researcher.js';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
export interface DesignProgress {
  calls: number; maxCalls: number; stagnant: number; feedback: string;
  events?: PlanningStatus[]; waitingSince?: string; reflectionRequired?: boolean;
  predictions: Array<{ prediction: string; actual: string; difference?: string; lesson?: string }>;
  skills: Array<{ method: string; boundary: string; status: 'candidate' }>;
  usage: Array<{ id: string; usage: Record<string, unknown> | null }>;
  rejectedAction?: { markdown: string; error: string };
  cycleDimensions?: string[]; bestScore?: number; error?: string;
}
export type DesignModel = (messages: Array<{ role: 'system' | 'user'; content: string }>, signal: AbortSignal) => Promise<ModelReply>;
export const initialDesign = (): DesignProgress => ({ calls: 0, maxCalls: 30, stagnant: 0, feedback: '', predictions: [], skills: [], usage: [] });
/** Contract comes from an already frozen research baseline; model actions cannot edit it. */
export function createContract(report: string, kinds: string[]): Contract {
  // Showcase is an application publishing requirement, not an inferred user wish.
  kinds = [...new Set([...kinds, 'showcase'])];
  const checks = {
    breadth: [{ id: 'requirements-covered', weight: 1, minimum: 1 }, { id: 'deliverables-covered', weight: 1, minimum: 1 }],
    depth: [{ id: 'alternatives-tradeoffs-risks', weight: 1, minimum: 1 }],
    detail: [{ id: 'executable-specifications', weight: 1, minimum: 1 }],
  };
  return { version: hash({ report, kinds, checks }), requirementVersion: hash(report), requiredDeliverables: kinds, checks, thresholds: { breadth: 1, depth: 1, detail: 1 } };
}
const instructions = `You are Dreamatic Designer. Return ONLY the one next Markdown action, never JSON. Do not append the other examples or a complete future execution sequence. Reviews, reflection and finalization must wait for subsequent host turns after actual state changes. User requirements and the frozen contract cannot be changed. No generated media enter this planning loop.
# replace_plan
## prediction
Expected improvement
## scope
Design scope
## decision: concept-id
Alternatives, reasoning and tradeoffs
## artifact: document
### kind
document
### requirements
- r1
### decisions
- concept-id
### depends
(optional dependency IDs as bullet list)
### title
Formal title
### content
Complete Markdown deliverable; use #### or deeper for headings within this section.
### alternatives
Compared alternatives
### tradeoffs
Concrete tradeoffs
### risks
Limitations and risks
Repeat ## artifact: id for each deliverable. EVERY artifact, including images and videos, must have a nonempty ### title. kind must be document/image/video/showcase. Images need ### prompt, ### width, ### height. Videos need ### prompt, ### mode (text), ### duration (integer seconds), ### ratio (16:9 etc), ### resolution (720p etc), with no input references or audio. Defaults are requests, not detected support. Showcase needs title/content and depends on all other deliverables. Use required deliverable IDs exactly. Host supplies revision, hashes, workflow defaults, ports and edges; never output these program fields.
To evaluate: # record_review, ## dimension: breadth (or depth/detail), repeat ## check: check-id with ### score (0, 0.5, 1) and ### evidence (actual node:ID or artifact:ID or decision:ID and justification; plan:nodes/plan:requirements/plan:scope may locate missing coverage. Use IDs from the Evidence locations list).
After all three evaluations, use # reflect_prediction with ## difference (compare the prediction with actual reviews and explain shortfalls) and ## lesson (general planning lesson and next action). This is a concise public outcome summary, not private reasoning. Reflection is required before revising or finalizing the evaluated plan. You may include all three dimension groups within ONE record_review action; every group evaluates the same current plan. Inline ### score: 1 and ### evidence: node:ID are accepted. Never repeat a dimension. To propose a Skill: # propose_skill with ## method and ## boundary. Candidates are methods, not execution permissions.
To finish: # finalize_plan. Host requires valid graph, requirement coverage and all three current-plan reviews. Explain gaps honestly, do not inflate scores. Return only public design rationale, never private chain-of-thought.`;
export function contractMarkdown(contract: Contract): string {
  return '# Delivery contract\n\n' + `Contract version: ${contract.version}\nRequirement version: ${contract.requirementVersion}\n\n` + section('Required deliverables', list(contract.requiredDeliverables)) + Object.entries(contract.checks).map(([dimension, checks]) => section(dimension, checks.map(check => `- ${check.id}: minimum ${check.minimum}, weight ${check.weight}`).join('\n'))).join('');
}
/** Accept only the first proposed action; never execute predicted reviews/finalization in the same response. */
export function firstDesignAction(text: string): { markdown: string; trailing: boolean } {
  const lines = text.trim().replace(/\r\n/g, '\n').split('\n');
  if (/^```(?:md|markdown)?\s*$/.test(lines[0] ?? '') && lines.at(-1) === '```') { lines.shift(); lines.pop(); }
  let fence = ''; let first = false;
  for (let i = 0; i < lines.length; i++) {
    const code = /^\s*(`{3,}|~{3,})/.exec(lines[i]!);
    if (code) { if (!fence) fence = code[1]![0]!; else if (fence === code[1]![0]) fence = ''; continue; }
    if (fence) continue;
    if (/^#\s+(replace_plan|record_review|reflect_prediction|propose_skill|finalize_plan)\s*$/.test(lines[i]!)) {
      if (first) return { markdown: lines.slice(0, i).join('\n').trim(), trailing: true };
      first = true;
    }
  }
  return { markdown: lines.join('\n'), trailing: false };
}
export function parseDesignAction(text: string, state: TaskSnapshot): any {
  const document = firstDesignAction(text).markdown;
  if (/^#\s+record_review\s*(?:\n|$)/.test(document)) { const reviews = parseMarkdownReviews(document, state.planHash); return { action: 'record_review', review: reviews[0], reviews }; }
  const { name, fields } = actionDocument(document);
  if (name === 'replace_plan') {
    const entries = [...fields].filter(([key]) => key.startsWith('artifact:'));
    const types: Record<string, string> = { document: 'markdown', image: 'image', video: 'video', showcase: 'html' };
    const specs = entries.map(([key, body]) => ({ id: key.slice(9).trim(), fields: sections(body, 3) }));
    const nodes = specs.map(({ id, fields: f }) => {
      const kind = field(f, 'kind'); if (!types[kind]) throw new Error('Unknown artifact kind');
      const contentSpec: Record<string, unknown> = {};
      for (const key of ['title', 'content', 'prompt', 'alternatives', 'tradeoffs', 'risks', 'mode', 'ratio', 'resolution']) if (f.has(key)) contentSpec[key] = f.get(key)!;
      for (const key of ['width', 'height', 'duration']) if (f.has(key)) contentSpec[key] = Number(f.get(key));
      return { id, kind, requirementIds: bullets(f.get('requirements')), decisionIds: bullets(f.get('decisions')), required: true, deliverable: true, workflowRef: kind, workflowVersion: '1', contentSpec, parameters: {}, inputs: bullets(f.get('depends')).map(dep => ({ name: dep, type: types[field(specs.find(s => s.id === dep)?.fields ?? new Map(), 'kind')] })), outputs: [{ name: 'file', type: types[kind] }], acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }] };
    });
    return { action: name, baseRevision: state.planRevision, prediction: field(fields, 'prediction'), plan: { schemaVersion: 1, requirementVersion: state.contract!.requirementVersion, contractVersion: state.contract!.version, scope: field(fields, 'scope'), requirements: (state.research!.requirements ?? [state.research!.report!]).map((_, i) => 'r' + (i + 1)), decisions: [...fields].filter(([key]) => key.startsWith('decision:')).map(([key, rationale]) => ({ id: key.slice(9).trim(), rationale })), nodes, edges: specs.flatMap(s => bullets(s.fields.get('depends')).map(dep => ({ from: dep, output: 'file', to: s.id, input: dep }))) } };
  }

  if (name === 'reflect_prediction') return { action: name, difference: field(fields, 'difference'), lesson: field(fields, 'lesson') };
  if (name === 'propose_skill') return { action: name, method: field(fields, 'method'), boundary: field(fields, 'boundary') };
  return { action: name };
}

export function planningIssues(plan: Plan, kinds: string[], supportedKinds: string[]): string[] {
  const issues: string[] = [];
  if (plan.nodes.length > 30) issues.push('Plan has more than 30 artifacts');
  for (const kind of kinds) {
    const node = plan.nodes.find(n => n.id === kind);
    if (!node) issues.push(`Missing required artifact: ${kind}`);
    else if (node.kind !== kind || !node.required || !node.deliverable) issues.push(`Required artifact ${kind} must have kind ${kind}, required=true and deliverable=true; found kind ${node.kind}. Do not substitute another media kind.`);
  }
  const showcase = plan.nodes.filter(n => n.kind === 'showcase');
  if (showcase.length !== 1) issues.push(`Plan requires exactly one showcase; found ${showcase.length}`);
  for (const page of showcase) for (const node of plan.nodes) {
    if (node.deliverable && node.id !== page.id && !plan.edges.some(e => e.from === node.id && e.to === page.id)) issues.push(`Showcase ${page.id} must depend on deliverable ${node.id}`);
  }
  try { validateVideoPlan(plan); } catch (error) { issues.push(String(error)); }
  for (const node of plan.nodes) {
    const spec = node.contentSpec, prefix = `Artifact ${node.id}: `;
    if (!supportedKinds.includes(node.kind)) issues.push(prefix + `unsupported kind ${node.kind}; available: ${supportedKinds.join(', ')}`);
    if (node.workflowRef !== node.kind || node.workflowVersion !== '1') issues.push(prefix + 'workflow must match kind at version 1');
    if (node.acceptance.some(a => a.id !== 'file-valid' || a.mode !== 'automatic')) issues.push(prefix + 'use automatic file-valid acceptance');
    if (node.outputs.length !== 1 || node.outputs[0]?.name !== 'file' || node.outputs[0]?.type !== ({ document: 'markdown', image: 'image', video: 'video', showcase: 'html' }[node.kind])) issues.push(prefix + 'output must be file with the type matching kind');
    if (typeof spec.title !== 'string' || !spec.title.trim()) issues.push(prefix + 'title is required');
    if (node.kind === 'image') {
      if (typeof spec.prompt !== 'string' || !spec.prompt.trim()) issues.push(prefix + 'image prompt is required');
      if (!Number.isSafeInteger(spec.width) || !Number.isSafeInteger(spec.height) || Number(spec.width) < 256 || Number(spec.height) < 256 || Number(spec.width) * Number(spec.height) > 4096 * 4096) issues.push(prefix + 'image width/height must be integers >=256, total pixels <=16777216');
    } else if (node.kind !== 'video') {
      if (typeof spec.content !== 'string' || !spec.content.trim()) issues.push(prefix + 'content is required');
      if (node.kind === 'document') for (const key of ['alternatives', 'tradeoffs', 'risks']) {
        if (typeof spec[key] !== 'string' || !String(spec[key]).trim()) issues.push(prefix + `document ${key} is required`);
      }
    }
  }
  return issues;
}
export function planningFeasible(plan: Plan, kinds: string[], supportedKinds: string[]): boolean {
  return planningIssues(plan, kinds, supportedKinds).length === 0;
}
export async function runDesigner(options: { state: TaskSnapshot; signal: AbortSignal; supportedKinds: string[]; save: (state: TaskSnapshot) => Promise<void>; model?: DesignModel }): Promise<TaskSnapshot> {
  let state = structuredClone(options.state);
  if (!state.research?.report) throw new Error('Research baseline missing');
  const requirements = state.research.requirements ?? [state.research.report];
  if (!state.contract) state.contract = createContract(state.research.report, state.research.deliverables ?? ['document', 'image', 'showcase']);
  const kinds = state.contract.requiredDeliverables;
  state.design ??= initialDesign(); finishPlanningWait(state, true); delete state.design.error; state.phase = 'planning'; planningStatus(state, '规划初始化', '读取固定需求与交付契约，差距从未评估状态开始；生成产物不参与规划循环。'); await options.save(state);
  const skillRoot = fileURLToPath(new URL('../../../../.pi/skills/', import.meta.url));
  const skillNames = (await readdir(skillRoot, { withFileTypes: true }).catch(() => [])).filter(entry => entry.isDirectory() && /^(design-review|visual-composition|concept-showcase-storytelling)$/.test(entry.name)).map(entry => entry.name);
  const skills = await Promise.all(skillNames.map(async name => ({ name, content: (await readFile(join(skillRoot, name, 'SKILL.md'), 'utf8')).slice(0, 8000) })));
  if (kinds.some(kind => !options.supportedKinds.includes(kind))) { state.phase = 'blocked'; state.design.error = 'Required media capability unavailable: ' + kinds.filter(k => !options.supportedKinds.includes(k)).join(', '); await options.save(state); return state; }
  const config = options.model ? undefined : researcherConfig('designer');
  const ask: DesignModel = options.model ?? ((messages, signal) => requestModel(config!, messages, signal));
  while (state.design!.calls < state.design!.maxCalls) {
    options.signal.throwIfAborted();
    const context = section('Application capabilities', `Available artifact kinds: ${options.supportedKinds.join(', ')}. Required IDs must retain the same kind as the delivery contract. Validation failures identify specification problems; do not infer that an available capability is unavailable.`, 1) + videoPlanningContext() + '\n' + '# Planning context\n\n' + `Revision: ${state.planRevision}\nPlan hash: ${state.planHash ?? 'none'}\nReviewed: ${Object.keys(state.reviews).join(',')}\n\n` + section('Research', state.research!.report!, 1) + section('Requirements', list(requirements.map((text, i) => `r${i + 1}: ${text}`)), 1) + contractMarkdown(state.contract!) + section('Current plan', state.plan ? actionMarkdown({ action: 'replace_plan', prediction: 'Current accepted planning state', plan: state.plan }) : 'Empty', 1) + section('Current gaps', list(planningGaps(state)), 1) + section('Prediction and evaluation history', state.design!.predictions.map(p => `- 预测：${p.prediction}\n- 实际：${p.actual}\n- 差异：${p.difference ?? '待三维评估后总结'}\n- 经验：${p.lesson ?? '待总结'}`).join('\n\n') + `\nReflection required: ${state.design!.reflectionRequired ? 'yes' : 'no'}`, 1) + section('Reviews', Object.values(state.reviews).map(review => actionMarkdown({ action: 'record_review', review })).join('\n'), 1) + section('Evidence locations', state.plan ? list([...state.plan.nodes.map(n => 'node:' + n.id + ' (also artifact:' + n.id + ')'), ...state.plan.decisions.map(d => 'decision:' + d.id), 'plan:scope', 'plan:requirements', 'plan:nodes', 'plan:decisions', 'plan:dependencies']) : 'No nodes yet; use plan:scope or plan:nodes to describe missing coverage.', 1) + section('Feedback', (state.design!.feedback || 'None') + (state.design!.rejectedAction ? '\n\nRejected Markdown action:\n\n' + state.design!.rejectedAction.markdown : ''), 1) + section('Knowledge', skills.map(s => `## ${s.name}\n\n${s.content}`).join('\n'), 1) + section('Skill candidates', state.design!.skills.map(s => `- ${s.method}\n  Boundary: ${s.boundary}`).join('\n'), 1);
    if (context.length > 150000) throw new Error('Planning context budget exceeded');
    state.design!.calls++; state.design!.waitingSince = new Date().toISOString();
    planningStatus(state, '等待模型响应', `第 ${state.design!.calls}/${state.design!.maxCalls} 次调用；规划修订 ${state.planRevision}。当前关注：${planningGaps(state).slice(0, 3).join(' ')}`, 'running');
    await options.save(state);
    let reply: ModelReply;
    try { reply = await ask([{ role: 'system', content: instructions }, { role: 'user', content: context }], options.signal); }
    catch (error) { finishPlanningWait(state, true); planningStatus(state, '模型请求失败', error instanceof Error ? error.message : '模型请求失败', 'error'); state.design!.usage.push({ id: randomUUID(), usage: null }); await options.save(state); throw error; }
    finishPlanningWait(state);
    state.design!.usage.push({ id: randomUUID(), usage: reply.usage ?? null }); await options.save(state);
    options.signal.throwIfAborted();
    let next = structuredClone(state);
    try {
      const proposed = firstDesignAction(reply.text);
      const action = parseDesignAction(proposed.markdown, state);
      if (state.design!.reflectionRequired && ['replace_plan', 'finalize_plan'].includes(action.action)) throw new Error('Complete # reflect_prediction with ## difference and ## lesson before revising or finalizing this evaluated plan.');
      if (action.action === 'replace_plan') {
        if (typeof action.prediction !== 'string' || !action.prediction.trim()) throw new Error('Prediction required');
        next = replacePlan(next, action.plan as Plan, action.baseRevision);
        const expectedIds = requirements.map((_, i) => 'r' + (i + 1));
        if (next.plan!.requirements.length !== expectedIds.length || expectedIds.some(id => !next.plan!.requirements.includes(id) || !next.plan!.nodes.some(n => n.requirementIds.includes(id)))) throw new Error('Confirmed requirements not covered');
        const issues = planningIssues(next.plan!, kinds, options.supportedKinds);
        if (issues.length) throw new Error('Planning specification invalid:\n' + issues.join('\n'));
        next.design!.cycleDimensions = [];
        if (next.planRevision !== state.planRevision) next.design!.predictions.push({ prediction: action.prediction.slice(0, 2000), actual: 'Plan revision ' + next.planRevision + '; awaiting current-hash evaluation' });
        planningStatus(next, '规划动作已执行', `修订 ${next.planRevision}：${action.prediction}；节点 ${next.plan!.nodes.length} 个，依赖 ${next.plan!.edges.length} 条，等待三维评估。`);
      } else if (action.action === 'record_review') {
        for (const review of (action.reviews ?? [action.review]) as Review[]) {
          next = recordReview(next, review);
          planningStatus(next, '完备性评估', `${review.dimension}：${review.items.map(i => `${i.id}=${i.score}；${i.evidence}`).join('；')}`);
          next.design!.cycleDimensions = [...new Set([...(next.design!.cycleDimensions ?? []), review.dimension])];
        }
      }
      else if (action.action === 'reflect_prediction') {
        const prediction = next.design!.predictions.at(-1);
        if (!next.design!.reflectionRequired || !prediction) throw new Error('No evaluated prediction awaiting reflection');
        if (action.difference.length > 3000 || action.lesson.length > 3000) throw new Error('Keep reflection concise');
        prediction.difference = action.difference; prediction.lesson = action.lesson; next.design!.reflectionRequired = false;
        planningStatus(next, '预测误差与经验', action.difference + '\n下一步：' + action.lesson);
      }
      else if (action.action === 'propose_skill') {
        if (typeof action.method !== 'string' || !action.method.trim() || typeof action.boundary !== 'string' || !action.boundary.trim() || action.method.length > 3000 || action.boundary.length > 3000 || next.design!.skills.length >= 20) throw new Error('Invalid skill candidate');
        next.design!.skills.push({ method: action.method, boundary: action.boundary, status: 'candidate' });
      } else if (action.action === 'finalize_plan') {
        if (next.plan) { const issues = planningIssues(next.plan, kinds, options.supportedKinds); if (issues.length) throw new Error('Planning specification invalid:\n' + issues.join('\n')); }
        next = finalizePlan(next, next.contract!, plan => planningFeasible(plan, kinds, options.supportedKinds)); planningStatus(next, '规划已冻结', '三维评估及程序门禁通过，即将进入 Builder；此时尚未生成最终作品。'); }
      else throw new Error('Unsupported planning action');
      next.design!.feedback = proposed.trailing ? 'Only the FIRST action was applied. Trailing actions were NOT executed. Return exactly one next action using the actual current plan and reviews; do not repeat the entire protocol.' : ''; delete next.design!.rejectedAction;
      // Evaluation cycles, not individual review events, determine stagnation.
      if (action.action === 'record_review' && next.design!.cycleDimensions?.length === 3) {
        next.design!.cycleDimensions = []; next.design!.reflectionRequired = true;
        planningStatus(next, '三维评估完成', planningGaps(next).join('\n') || '当前契约未发现未达标项，接下来对比预测与实际评价。');
        const prediction = next.design!.predictions.at(-1);
        if (prediction) prediction.actual = Object.values(next.reviews).map(review => `${review!.dimension}: ${review!.items.map(item => `${item.id}=${item.score}`).join(', ')}`).join('\n');
        const score = Object.values(next.reviews).flatMap(r => r!.items).reduce((sum, item) => sum + item.score, 0);
        if (score <= (next.design!.bestScore ?? -1)) next.design!.stagnant++; else { next.design!.bestScore = score; next.design!.stagnant = 0; }
        if (next.design!.stagnant >= 3) next.phase = 'no_progress';
      }
    } catch (error) { next = structuredClone(state); next.design!.feedback = String(error).slice(0, 3000); planningStatus(next, '规划动作未通过校验', next.design!.feedback, 'error'); next.design!.rejectedAction = { markdown: reply.text.slice(0, 8000), error: next.design!.feedback }; }
    state = next; await options.save(state);
    if (state.phase !== 'planning') return state;
  }
  state.phase = 'budget_exhausted'; state.design!.error = 'Designer call budget exhausted'; await options.save(state); return state;
}
export function renderPlan(state: TaskSnapshot): string {
  return '# 设计规划\n\n' + `状态：${state.phase}；修订：${state.planRevision}\n\n` + (state.plan ? actionMarkdown({ action: 'replace_plan', prediction: '当前规划', plan: state.plan }) : '尚无有效规划。');
}
