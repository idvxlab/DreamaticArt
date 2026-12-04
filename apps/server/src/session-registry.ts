import { mediaSummary, reportedTokens } from './native/media-usage.js';
import { beginTiming, closeTiming, observedDuration } from './native/timing.js';
import { planningGraph } from './native/graph-view.js';
import { nativeVideoAvailable, validateVideoPlan } from './native/video.js';
import { videoSettings } from './video-config.js';
import { finishPlanningWait } from './native/planning-progress.js';
import { buildPlan, type Workflow } from './native/builder.js';
import { nativeWorkflows } from './native/workflows.js';
import { assemblePresentation } from './native/delivery.js';
import { hash } from './native/validation.js';
import { commitNativeDelivery } from './solution-versions.js';
import { runDesigner, renderPlan, contractMarkdown, type DesignModel } from './native/designer.js';
import { lockWorkspace } from './native/workspace-lock.js';
import { workflowInventory } from './workflow-store.js';
import { atomicWrite } from './native/io.js';
import { TaskStore } from './native/store.js';
import { emptyResearch, runResearch } from './native/researcher.js';
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface SessionView {
  id: string;
  title: string;
  createdAt: string;
  running: boolean;
  messages: unknown[];
  recoveryError?: string;
  pendingClarification?: ClarificationRequest;
  projectId?: string;
}

export interface ClarificationQuestion {
  id: string;
  header: string;
  question: string;
  options?: Array<{ label: string; description: string }>;
  multiple: boolean;
  custom: boolean;
  placeholder?: string;
  required: boolean;
}

export interface ClarificationRequest {
  id: string;
  title: string;
  context?: string;
  questions: ClarificationQuestion[];
}

// Native sessions own conversation state; old Pi registries are deliberately not loaded.
export class SessionRegistry {
  readonly #sessions = new Map<string, SessionView>();
  readonly #deleting = new Set<string>();
  readonly #stores = new Map<string, TaskStore>();
  readonly #running = new Map<string, { controller: AbortController; done: Promise<void> }>();
  #unlock: (() => Promise<void>) | undefined;
  #recovering = false;
  #saving: Promise<void> = Promise.resolve();
  constructor(private readonly repoRoot: string, private readonly workspaceDir: string, private readonly onBusyChanged?: (busy: boolean) => void, private readonly researchDependencies: Pick<Parameters<typeof runResearch>[0], 'model' | 'search'> & { designModel?: DesignModel; supportedKinds?: string[]; workflows?: Record<string, Workflow> } = {}) {}
  get busy(): boolean { return this.#running.size > 0; }
  private persist(): Promise<void> {
    if (this.#recovering) return Promise.resolve();
    const snapshot = { schemaVersion: 1, engine: 'dreamatic-native', sessions: [...this.#sessions.values()] };
    const next = this.#saving.then(() => atomicWrite(join(this.workspaceDir, 'native-sessions.json'), snapshot));
    this.#saving = next.catch(() => {}); return next;
  }
  private async store(view: SessionView): Promise<TaskStore> {
    if (!view.projectId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(view.projectId)) throw new Error('Invalid project');
    let store = this.#stores.get(view.id);
    if (!store) {
      store = new TaskStore(join(this.workspaceDir, 'runs', view.projectId, 'native', 'tasks', view.id));
      await store.initialize({ schemaVersion: 1, engine: 'dreamatic-native', taskId: view.id, projectId: view.projectId, lastSeq: 0, fencingToken: 1, phase: 'researching', planRevision: 0, reviews: {}, research: emptyResearch() });
      this.#stores.set(view.id, store);
    }
    return store;
  }
  private async project(view: SessionView, store: TaskStore): Promise<void> {
    const state = store.view(), root = join(this.workspaceDir, 'runs', view.projectId!);
    const research = state.research!;
    const briefPath = join(root, 'brief.json');
    const brief = await readFile(briefPath, 'utf8').then(JSON.parse);
    const inputs = research.messages.filter(m => m.role === 'user').map(m => m.content);
    brief.brief = inputs.join('\n\nUser revision:\n');
    if (inputs[0] && !brief.originalRequest) { brief.originalRequest = inputs[0]; brief.originalRequestSource = 'server_user_input'; }
    await atomicWrite(briefPath, brief);

    view.messages = research.messages.map(m => ({ ...m, timestamp: Date.now() }));
    if (research.pending) view.pendingClarification = research.pending; else delete view.pendingClarification;
    const status = !research.messages.length ? 'draft' : state.phase === 'needs_input' ? 'waiting_for_user' : state.phase === 'delivered' ? 'completed' : state.phase === 'failed' ? 'error' : ['researching', 'planning', 'building'].includes(state.phase) ? 'active' : 'interrupted';
    await atomicWrite(join(root, 'run-state.json'), { runId: view.projectId, status, nativeStatus: state.phase, stages: { research: research.report ? 'completed' : state.phase === 'researching' ? 'active' : 'pending', design: state.planHash && ['plan_ready', 'building', 'delivered'].includes(state.phase) ? 'completed' : state.phase === 'planning' ? 'active' : 'pending', build: state.phase === 'delivered' ? 'completed' : state.phase === 'building' ? 'active' : 'pending' }, updatedAt: new Date().toISOString() });
    if (research.rejectedAction) await atomicWrite(join(root, 'context/native/tasks', view.id, 'research-validation.md'), '# 研究报告校验问题\n\n' + research.rejectedAction.error + '\n\n## 被拒绝的 Markdown 动作\n\n' + research.rejectedAction.markdown);
    else if (research.report) await atomicWrite(join(root, 'context/native/tasks', view.id, 'research-validation.md'), '# 研究报告校验\n\n当前报告校验已通过，历史错误保留在任务事件记录中。');
    const draft = research.report ?? '# 需求调研草稿\n\n' + research.messages.map(m => `## ${m.role === 'user' ? '用户' : 'Researcher'}\n\n${m.content}`).join('\n\n');
    await atomicWrite(join(root, 'context/native/tasks', view.id, 'research.md'), draft);
    await atomicWrite(join(root, 'context/native/tasks', view.id, 'run-summary.md'), `# 设计任务运行记录\n\n状态：${state.phase}\n\n累计模型调用：${research.calls}\n\n本次用户回合调用：${research.turnCalls ?? 0}/${research.maxCalls}\n\n澄清轮次：${research.clarificationRound ?? 0}（不设固定上限）\n\n搜索：${research.searches}/${research.maxSearches}\n\nDesigner 调用：${state.design?.calls ?? 0}\n\n用量缺报调用：${research.usage.filter(u => !u.usage).length + (state.design?.usage.filter(u => !u.usage).length ?? 0)}\n\n${state.design?.error ?? research.error ?? ''}\n\n${state.phase === 'delivered' ? '当前契约下的必需产物已通过文件验收并保存方案版本；不表示已经公网发布。' : '任务尚未完成；请查看当前阶段、规划差距或构建记录。'}\n`);
    if (state.contract) await atomicWrite(join(root, 'context/native/tasks', view.id, 'contract.md'), contractMarkdown(state.contract));
    if (state.design) {
      await atomicWrite(join(root, 'context/native/tasks', view.id, 'plan.md'), renderPlan(state));
      await atomicWrite(join(root, 'context/native/tasks', view.id, 'review.md'), '# 规划评估与差距\n\n' + Object.values(state.reviews).map(review => `## ${review!.dimension}\n\n` + review!.items.map(item => `- ${item.id}: ${item.score}\n  ${item.evidence}`).join('\n')).join('\n\n') + '\n\n## 反馈\n\n' + (state.design.error ?? (state.design.feedback || '无')) + (state.design.rejectedAction ? '\n\n## 被拒绝的 Markdown 动作\n\n' + state.design.rejectedAction.markdown : '') + '\n\n## 预测与实际\n\n' + state.design.predictions.map(p => `- 预测：${p.prediction}\n- 实际：${p.actual}`).join('\n'));

    }
    const calls = [...research.usage, ...(state.design?.usage ?? [])];
    const totals = calls.map(call => reportedTokens(call.usage)).filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0);
    const mediaUsage = mediaSummary(state.build ?? {}, state.plan?.nodes.filter(n => n.kind === 'image' || n.kind === 'video').map(n => n.id) ?? []);
    const summary: import('@dreamatic/project-data').NativeRunSummary = { schemaVersion: 2, engine: 'dreamatic-native', taskId: view.id, outcome: state.phase, modelCalls: { researcher: research.calls, designer: state.design?.calls ?? 0 }, reportedTokens: totals.length ? totals.reduce((a, b) => a + b, 0) : null, unreportedModelCalls: research.calls + (state.design?.calls ?? 0) - totals.length, imageCalls: state.plan?.nodes.filter(n => n.kind === 'image').reduce((count, n) => count + (state.build?.[n.id]?.attempts ?? 0), 0) ?? 0, imageUsage: mediaUsage.legacyAttempts ? 'not_collected' : 'collected', mediaUsage, durationMs: observedDuration(state.timing), timingIncomplete: state.timing?.incomplete ?? true, deliverables: state.plan?.nodes.filter(n => state.build?.[n.id]?.status === 'succeeded' && n.deliverable).map(n => ({ kind: n.kind === 'showcase' ? 'page' : n.kind, path: `runs/${view.projectId}/${state.build![n.id]!.outputs!.file!.path}`, label: String(n.contentSpec.title) })) ?? [] };
    if (state.presentation) summary.deliverables.push({ kind: 'page', path: `runs/${view.projectId}/${state.presentation.artifact.path}`, label: '项目展示页（应用本地装配）' });
    await atomicWrite(join(root, 'native/tasks', view.id, 'summary.json'), summary);
    await atomicWrite(join(root, 'native/view.json'), { searchLog: research.searchLog ?? [], summary, phase: state.phase, messages: research.messages, pending: research.pending ?? null, report: research.report ?? null, calls: research.calls, turnCalls: research.turnCalls ?? 0, clarificationRound: research.clarificationRound ?? 0, maxCalls: research.maxCalls, error: research.error ?? state.design?.error ?? null, researchError: research.error ?? null, build: state.build ?? null, presentation: state.presentation ?? null, deliveryVersion: state.deliveryVersion ?? null, design: state.design ? { graph: planningGraph(state), events: state.design.events ?? [], waitingSince: state.design.waitingSince ?? null, calls: state.design.calls, maxCalls: state.design.maxCalls, revision: state.planRevision, planHash: state.planHash ?? null, feedback: state.design.feedback, scores: Object.fromEntries(Object.entries(state.reviews).map(([key, review]) => [key, review!.items.map(item => item.score)])) } : null });
    await this.persist();
  }
  async initialize(): Promise<void> {
    await mkdir(this.workspaceDir, { recursive: true });
    this.#unlock = await lockWorkspace(this.workspaceDir);
    try {
    const saved = await readFile(join(this.workspaceDir, 'native-sessions.json'), 'utf8').then(JSON.parse).catch(e => { if (e.code === 'ENOENT') return { schemaVersion: 1, engine: 'dreamatic-native', sessions: [] }; throw e; });
    if (saved.schemaVersion !== 1 || saved.engine !== 'dreamatic-native' || !Array.isArray(saved.sessions)) throw new Error('Invalid native session registry');
    this.#recovering = true;
    for (const raw of saved.sessions as SessionView[]) {
      const view: SessionView = { ...raw, running: false };
      try {
        if (!/^[\w-]{1,120}$/.test(view.id) || !view.projectId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(view.projectId)) throw new Error('Invalid session/project identity');
        // Check before TaskStore creates directories: never resurrect a deleted project.
        JSON.parse(await readFile(join(this.workspaceDir, 'runs', view.projectId, 'brief.json'), 'utf8'));
        if (view.recoveryError === 'PROJECT_DELETED') { this.#sessions.set(view.id, view); continue; }
        delete view.recoveryError;
        this.#sessions.set(view.id, view);
        const store = await this.store(view), state = store.view();
        if (state.timing?.activeId || (['researching', 'planning', 'building'].includes(state.phase) && state.lastSeq > 0)) await store.commit(randomUUID(), state.lastSeq, state.fencingToken, s => { closeTiming(s.timing, true); finishPlanningWait(s, true); return { ...s, phase: ['researching', 'planning', 'building'].includes(s.phase) ? 'interrupted' : s.phase, fencingToken: s.fencingToken + 1 }; });
        await this.project(view, store);
      } catch (error) {
        view.recoveryError = view.recoveryError === 'PROJECT_DELETED' ? 'PROJECT_DELETED' : (error instanceof Error ? error.message : String(error));
        this.#sessions.set(view.id, view); this.#stores.delete(view.id);
        console.warn(`[native] Skipped session ${view.id} for project ${view.projectId ?? '(missing)'}: ${view.recoveryError}`);
      }
    }
    this.#recovering = false;
    await this.persist();
    } catch (error) { this.#recovering = false; await this.#unlock?.(); this.#unlock = undefined; throw error; }
  }
  async create(title = 'Untitled design', projectId?: string): Promise<SessionView> {
    const session: SessionView = { id: randomUUID(), title, createdAt: new Date().toISOString(), running: false, messages: [], ...(projectId ? { projectId } : {}) };
    this.#sessions.set(session.id, session);
    try { await this.persist(); } catch (e) { this.#sessions.delete(session.id); throw e; }
    return this.view(session.id);
  }
  async execute(id: string, projectId: string, text: string, emit: (event: unknown) => void, images: Array<{ data: string; mimeType: string }> = [], requestId: string = randomUUID()): Promise<void> {
    const view = this.#sessions.get(id);
    if (!view || view.recoveryError || view.projectId !== projectId) throw new Error('Session does not belong to this project');
    if (this.#deleting.has(projectId)) throw new Error('Project deletion in progress');
    if (images.length) throw new Error('Native research image input is not yet supported; describe the reference in text.');
    if (!text.trim() || text.length > 16000) throw new Error('Invalid research input');
    if ([...this.#running.keys()].some(key => this.#sessions.get(key)?.projectId === projectId)) throw new Error('Project is already running');
    const controller = new AbortController();
    let finish!: () => void; const done = new Promise<void>(resolve => { finish = resolve; });
    this.#running.set(id, { controller, done }); view.running = true; this.onBusyChanged?.(true);
    try {
      const store = await this.store(view); let state = store.view();
      if (state.research?.acceptedRequests?.includes(requestId)) { emit({ type: 'snapshot', session: this.view(id) }); emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, projectId) }); return; }
      if (state.phase !== 'delivered') state = await store.commit(randomUUID(), state.lastSeq, state.fencingToken, s => ({ ...s, timing: beginTiming(s.timing, randomUUID(), s.lastSeq > 0) }));
      if (state.research?.report) {
        if (state.phase === 'delivered') throw new Error('Design already delivered. Use the existing edit or new-project entry.');
        if (state.plan && state.frozenPlanHash === state.planHash && ['plan_ready', 'interrupted', 'failed', 'blocked'].includes(state.phase)) { await this.build(view, store, controller.signal, emit); return; }
        await this.design(view, store, controller.signal, emit); return;
      }
      state = await store.commit(randomUUID(), state.lastSeq, state.fencingToken, s => { const research = s.research!; research.turnCalls = 0; research.feedback = ''; delete research.rejectedAction; if (research.pending) (research.clarificationHistory ??= []).push({ request: research.pending, userReply: text }); (research.acceptedRequests ??= []).push(requestId); research.messages.push({ role: 'user', content: text }); delete research.pending; delete research.error; return { ...s, phase: 'researching' }; });
      await this.project(view, store); emit({ type: 'snapshot', session: this.view(id) }); emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, projectId) });
      await runResearch({ ...this.researchDependencies, state: state.research!, signal: controller.signal, save: async research => {
        const current = store.view();
        await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => ({ ...s, research, phase: research.pending ? 'needs_input' : research.report ? 'blocked' : 'researching' }));
        await this.project(view, store); emit({ type: 'snapshot', session: this.view(id) }); emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, projectId) });
      } });
      const current = store.view();
      await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => {
        s.research!.messages.push({ role: 'assistant', content: s.research!.pending ? s.research!.pending.title + '\n' + s.research!.pending.questions.map(q => q.question).join('\n') : '需求调研报告已生成，正在检查交付契约与设计规划能力。' }); return s;
      });
      await this.project(view, store);
      if (store.view().research?.report) await this.design(view, store, controller.signal, emit);
    } catch (error) {
      const store = this.#stores.get(id);
      if (store && ['researching', 'planning', 'building'].includes(store.view().phase)) { const current = store.view(); await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => { const message = controller.signal.aborted ? 'Stopped; progress retained.' : String(error); const origin = s.phase; s.phase = controller.signal.aborted ? 'interrupted' : (s.research!.turnCalls ?? s.research!.calls) >= s.research!.maxCalls ? 'budget_exhausted' : 'failed'; if (origin !== 'researching' && s.design) s.design.error = message; else s.research!.error = message; return s; }); await this.project(view, store); }
      throw error;
    } finally {
      try {
        const store = this.#stores.get(id);
        if (store?.view().timing?.activeId) { const current = store.view(); await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => { closeTiming(s.timing); return s; }); await this.project(view, store); }
      } finally {
      this.#running.delete(id); view.running = false; this.onBusyChanged?.(this.busy); finish();
      }
      await this.persist(); emit({ type: 'snapshot', session: this.view(id) }); emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, projectId) });
    }
  }
  private async design(view: SessionView, store: TaskStore, signal: AbortSignal, emit: (event: unknown) => void): Promise<void> {
    const imageAvailable = Boolean(process.env.DREAMATIC_IMAGE_MODEL && process.env.DREAMATIC_IMAGE_BASE_URL && (process.env.DREAMATIC_IMAGE_API_KEY || process.env.DREAMATIC_API_KEY));
    const supportedKinds = this.researchDependencies.supportedKinds ?? ['document', 'showcase', ...(imageAvailable ? ['image'] : []), ...(nativeVideoAvailable() ? ['video'] : [])];
    await runDesigner({ state: store.view(), signal, supportedKinds, ...(this.researchDependencies.designModel ? { model: this.researchDependencies.designModel } : {}), save: async next => {
      const current = store.view();
      await store.commit(randomUUID(), current.lastSeq, current.fencingToken, () => next);
      await this.project(view, store);
      emit({ type: 'snapshot', session: this.view(view.id) });
      emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, view.projectId!) });
    } });
    if (store.view().phase === 'plan_ready') await this.build(view, store, signal, emit);
  }
  private async build(view: SessionView, store: TaskStore, signal: AbortSignal, emit: (event: unknown) => void): Promise<void> {
    let state = store.view();
    if (!state.plan || !state.planHash || state.frozenPlanHash !== state.planHash || hash(state.plan) !== state.planHash || !state.contract) throw new Error('No frozen plan');
    validateVideoPlan(state.plan);
    const video = videoSettings();
    const specification = hash({ ...(state.plan.nodes.some(n => n.kind === 'video') ? { video: { base: video.base, model: video.model, protocol: video.get('PROVIDER'), capabilities: video.capabilities } } : {}), planHash: state.planHash, workflows: state.plan.nodes.map(n => [n.workflowRef, n.workflowVersion]), imageModel: process.env.DREAMATIC_IMAGE_MODEL ?? '', imageBase: process.env.DREAMATIC_IMAGE_BASE_URL ?? '', imageEndpoint: process.env.DREAMATIC_IMAGE_GENERATION_ENDPOINT ?? '' });
    if (state.executionSpecHash && state.executionSpecHash !== specification) throw new Error('Execution configuration changed; explicit revalidation required');
    state = await store.commit(randomUUID(), state.lastSeq, state.fencingToken, s => { if (s.design) delete s.design.error; return { ...s, phase: 'building', executionSpecHash: specification }; });
    await this.project(view, store);
    const root = join(this.workspaceDir, 'runs', view.projectId!);
    const records = await buildPlan({ plan: state.plan!, executionSpecHash: specification, workflows: this.researchDependencies.workflows ?? nativeWorkflows(root, view.id), records: state.build ?? {}, concurrency: 2, signal, save: async build => {
      const current = store.view();
      await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => ({ ...s, build }));
      await atomicWrite(join(root, 'context/native/tasks', view.id, 'build-progress.md'), '# 构建进度\n\n' + Object.entries(build).map(([id, record]) => `## ${id}\n\n状态：${record.status}\n\n尝试：${record.attempts}\n\n${record.error ?? ''}`).join('\n\n'));
      await this.project(view, store);
      emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, view.projectId!) });
    } });
    if (state.plan!.nodes.some(n => records[n.id]?.status !== 'succeeded')) throw new Error('Build incomplete; inspect node errors in build-progress.md');
    signal.throwIfAborted();
    const artifacts: import('./solution-versions.js').DeliveryBundle['artifacts'] = state.plan!.nodes.map(n => ({ id: n.id, kind: n.kind, path: records[n.id]!.outputs!.file!.path, digest: records[n.id]!.outputs!.file!.digest, ...(records[n.id]!.outputs!.file!.posterPath ? { posterPath: records[n.id]!.outputs!.file!.posterPath!, posterDigest: records[n.id]!.outputs!.file!.posterDigest! } : {}) }));
    if (!state.plan!.nodes.some(n => n.kind === 'showcase')) {
      const presentation = await assemblePresentation({ root, taskId: view.id, title: view.title, plan: state.plan!, records, previous: state.presentation, signal });
      const saved = store.view();
      state = await store.commit(randomUUID(), saved.lastSeq, saved.fencingToken, s => ({ ...s, presentation }));
      let id = 'delivery-presentation';
      while (artifacts.some(a => a.id === id)) id += '-page';
      artifacts.push({ id, kind: 'showcase', path: presentation.artifact.path, digest: presentation.artifact.digest });
      await atomicWrite(join(root, 'context/native/tasks', view.id, 'delivery-presentation.md'), `# 交付展示页装配\n\n状态：完成\n\n来源：应用本地发布装配，不属于 Designer 冻结 DAG。\n\n原始计划：${state.planHash}\n\n输入指纹：${presentation.inputHash}\n\n文件：${presentation.artifact.path}\n\n复用已验证的构建结果；未调用模型或生成媒体。\n`);
      await this.project(view, store);
      emit({ type: 'workflow_snapshot', workflow: await workflowInventory(this.workspaceDir, view.projectId!) });
    }
    signal.throwIfAborted();
    const version = await commitNativeDelivery(this.workspaceDir, view.projectId!, { taskId: view.id, planHash: state.planHash!, executionSpecHash: specification, requirementVersion: state.contract!.requirementVersion, research: state.research!.report!, design: renderPlan(state), title: String(state.plan!.nodes.find(n => n.kind === 'showcase')?.contentSpec.title ?? view.title), artifacts, ...(state.presentation ? { presentation: state.presentation } : {}) });
    const current = store.view();
    await store.commit(randomUUID(), current.lastSeq, current.fencingToken, s => ({ ...s, phase: 'delivered', deliveryVersion: version }));
    await this.project(view, store);
  }
  async removeProject<T>(projectId: string, remove: () => Promise<T>): Promise<T> {
    if (this.#deleting.has(projectId) || [...this.#running.keys()].some(id => this.#sessions.get(id)?.projectId === projectId)) throw new Error('Wait for the current task before deleting this project');
    this.#deleting.add(projectId);
    try {
      const result = await remove();
      for (const view of this.#sessions.values()) if (view.projectId === projectId) { view.running = false; view.recoveryError = 'PROJECT_DELETED'; this.#stores.delete(view.id); }
      await this.persist(); return result;
    } finally { this.#deleting.delete(projectId); }
  }
  async list(): Promise<SessionView[]> { return [...this.#sessions.keys()].filter(id => !this.#sessions.get(id)?.recoveryError).map(id => this.view(id, false)).sort((a,b) => b.createdAt.localeCompare(a.createdAt)); }
  view(id: string, includeMessages = true): SessionView { const view = this.#sessions.get(id); if (!view || view.recoveryError) throw new Error('Unknown session or unavailable project'); return structuredClone({ ...view, messages: includeMessages ? view.messages : [] }); }
  async abort(id: string): Promise<{ id: string; interrupted: boolean }> { this.view(id); const active = this.#running.get(id); active?.controller.abort(); return { id, interrupted: Boolean(active) }; }
  async reloadConfiguration(): Promise<void> {}
  async dispose(): Promise<void> { const active = [...this.#running.values()]; for (const run of active) run.controller.abort(); await Promise.all(active.map(r => r.done)); this.#sessions.clear(); await this.#unlock?.(); this.#unlock = undefined; }
}
