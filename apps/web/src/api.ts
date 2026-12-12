import { appFetch as fetch, cloudMessage } from './cloud-client';
import type { EditAttempt, SolutionImageProgress } from '@dreamatic/project-data';
import type { AgentSession, Asset, CanvasState, RunView, SessionView, WorkflowEvent } from "./types";

async function parse<T>(response: Response): Promise<T> {
  const value = (await response.json()) as T | { error: string; code?: string };
  if (!response.ok && value && typeof value === "object" && "code" in value && value.code) throw Object.assign(new Error(cloudMessage(String(value.code))), {code:value.code});
  if (!response.ok) throw new Error("error" in (value as object) ? (value as { error: string }).error : response.statusText);
  return value as T;
}

/** Covers both headers and body; never automatically retries project creation. */
async function withResponseTimeout<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try { return await request(controller.signal); }
  catch (error) {
    if (controller.signal.aborted) throw new Error("The server took too long to respond. Reconnect to refresh the project list before trying again.");
    throw error;
  } finally { clearTimeout(timer); }
}

const getCache = new Map<string, { etag: string; value: unknown }>();
let cacheEpoch = 0;
const getInFlight = new Map<string, Promise<unknown>>();
export function resetApiCache(){cacheEpoch++;getCache.clear();getInFlight.clear();}
async function conditionalGet<T>(url: string): Promise<T> {
  const pending = getInFlight.get(url);
  if (pending) return pending as Promise<T>;
  const request = fetchConditional<T>(url); getInFlight.set(url, request);
  try { return await request; } finally { if (getInFlight.get(url) === request) getInFlight.delete(url); }
}
async function fetchConditional<T>(url: string): Promise<T> {
  const ticket = cacheEpoch;
  const cached = getCache.get(url);
  const result = await withResponseTimeout(async signal => {
    const response = await fetch(url, { signal, ...(cached ? { headers: { "If-None-Match": cached.etag } } : {}) });
    return { response, value: response.status === 304 && cached ? cached.value as T : await parse<T>(response) };
  });
  const { response, value } = result;
  const etag = response.headers.get("etag");
  if (etag && ticket === cacheEpoch) {
    getCache.delete(url); getCache.set(url, { etag, value });
    while (getCache.size > 128) getCache.delete(getCache.keys().next().value!);
  }
  return value;
}

export async function listSessions(): Promise<SessionView[]> {
  return conditionalGet("/api/sessions");
}

export async function createSession(projectId?: string, title?: string): Promise<SessionView> {
  // Server admission checks task state before quota; avoid stale client balance hiding a busy task.
  return withResponseTimeout(async signal => parse(await fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, title }), signal })));
}

export async function abortSession(sessionId: string): Promise<{ id: string; interrupted: boolean }> {
  return parse(await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/abort`, { method: "POST" }));
}

export async function listAssets(): Promise<Asset[]> {
  return conditionalGet("/api/assets");
}

export async function listRunAssets(runId: string): Promise<Asset[]> {
  return conditionalGet(`/api/runs/${encodeURIComponent(runId)}/assets`);
}

export async function getCanvasState(runId: string): Promise<CanvasState | null> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/canvas`));
}

export async function getHtmlPreview(runId: string, entry?: string): Promise<{ url: string; entries: Array<{ path: string; url: string }> }> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry ? { entry } : {}) }));
}

export async function saveCanvasState(runId: string, state: CanvasState): Promise<CanvasState> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/canvas`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state),
  }));
}

export async function listRuns(): Promise<RunView[]> {
  return conditionalGet("/api/runs?summary=1");
}

export async function getRun(runId: string): Promise<RunView> {
  return conditionalGet(`/api/runs/${encodeURIComponent(runId)}`);
}

export async function renameRun(runId: string, title: string): Promise<{ id: string; title: string }> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  }));
}

export async function deleteRun(runId: string): Promise<{ id: string; trashedPath: string }> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}`, { method: "DELETE" }));
}

export async function listAgentSessions(runId: string): Promise<AgentSession[]> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/agent-sessions`));
}

export async function getWorkflow(runId: string): Promise<WorkflowEvent[]> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/workflow`));
}

export type WorkflowStreamMessage =
  | { type: "snapshot"; workflow: WorkflowEvent[] }
  | { type: "workflow_event"; event: Record<string, unknown> };

export function streamWorkflow(runId: string, onEvent: (event: WorkflowStreamMessage) => void): () => void {
  let source: EventSource, disposed = false, failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const connect = () => {
    if (disposed) return;
    source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/workflow/stream`);
    source.onopen = () => { failures = 0; };
    // The server sends a fresh authoritative snapshot on every connection.
    source.onmessage = message => {
      if (disposed) return;
      try { onEvent(JSON.parse(message.data) as WorkflowStreamMessage); } catch { /* Ignore malformed events; next snapshot restores state. */ }
    };
    source.onerror = () => {
      source.close();
      if (!disposed) retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)));
    };
  };
  connect();
  return () => { disposed = true; clearTimeout(retry); source.close(); };
}

export interface HealthView {
  ok: boolean;
  processId: number;
  workspaceDir: string;
  profile: string;
  provider: string;
  model: string;
  imageModel: string;
  textApiReady: boolean;
  imageApiReady: boolean;
  runCount: number;
  cliSessionCount: number;
}

export async function getHealth(): Promise<HealthView> {
  return withResponseTimeout(async signal => parse(await fetch("/api/health", { signal })));
}

export interface ConfigField { key: string; label: string; module: string; example: string; description: string; type: string; defaultValue: string; options?: string[]; min?: number; max?: number; restartRequired?: boolean }
export interface RuntimeConfig {
  pendingApply?: boolean;
  applied?: { workspaceChanged: boolean; portChanged: boolean; port: number };
  envPath: string;
  modules: Array<{ id: string; title: string; description: string }>;
  fields: ConfigField[];
  values: Record<string, string>;
  secretConfigured: Record<string, boolean>;
  secrets?: Record<string, string>;
  providerName: string;
  providerType: string;
  baseUrl: string;
  model: string;
  searchProvider: string;
  imageBaseUrl: string;
  imageModel: string;
  imageGenerationEndpoint: string;
  imageDefaultSize: string;
  imageResponseFormat: string;
  textApiKeyConfigured: boolean;
  searchApiKeyConfigured: boolean;
  imageApiKeyConfigured: boolean;
}

export async function getRuntimeConfig(): Promise<RuntimeConfig> {
  return parse(await fetch("/api/config"));
}

export async function saveRuntimeConfig(config: RuntimeConfig & { textApiKey?: string; searchApiKey?: string; imageApiKey?: string }): Promise<RuntimeConfig> {
  return parse(await fetch("/api/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  }));
}

export interface PromptEvent {
  type: "agent_event" | "workflow_event" | "snapshot" | "error";
  agent?: string;
  invocationId?: string;
  event?: Record<string, unknown>;
  session?: SessionView;
  message?: string;
}

export async function streamPrompt(
  sessionId: string,
  text: string,
  images: Array<{ name?: string; data: string; mimeType: string }>,
  onEvent: (event: PromptEvent) => void,
  projectId?: string,
  onAccepted?: () => void,
): Promise<void> {
  const response = await fetch(`/api/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, images, projectId, compactEvents: true }),
  });
  if (!response.ok) await parse(response);
  onAccepted?.();
  if (!response.body) throw new Error(`Request failed: ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as PromptEvent);
    if (done) break;
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as PromptEvent);
}

/** Download the package without asking an agent to regenerate or export it. */
export async function downloadProject(runId: string, versionId?: string): Promise<void> {
  const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/export${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ""}`);
  if (!response.ok) {
    const value = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(value.error ?? "Project export failed");
  }
  if (response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/zip") {
    throw new Error("Export did not return a ZIP file. Restart the Dreamatic · Art server to load the export API, then try again.");
  }
  const blob = await response.blob();
  const expectedLength = response.headers.get("content-length");
  if (expectedLength && !response.headers.get("content-encoding") && Number(expectedLength) !== blob.size) {
    throw new Error("Project ZIP download is incomplete. Please retry Export.");
  }
  const header = new DataView(await blob.slice(0, 4).arrayBuffer());
  const tailBytes = await blob.slice(Math.max(0, blob.size - 65_557)).arrayBuffer();
  const tail = new DataView(tailBytes);
  let complete = false;
  for (let offset = tail.byteLength - 22; offset >= 0; offset--) {
    if (tail.getUint32(offset, true) !== 0x06054b50 || offset + 22 + tail.getUint16(offset + 20, true) !== tail.byteLength) continue;
    const directorySize = tail.getUint32(offset + 12, true);
    const directoryOffset = tail.getUint32(offset + 16, true);
    const endOffset = blob.size - tail.byteLength + offset;
    // ZIP64 carries its sizes in the preceding ZIP64 directory records.
    complete = directoryOffset + directorySize === endOffset || (directoryOffset === 0xffffffff && directorySize === 0xffffffff);
    break;
  }
  if (header.byteLength !== 4 || ![0x04034b50, 0x06054b50].includes(header.getUint32(0, true)) || !complete) {
    throw new Error("Project ZIP is invalid or incomplete. Please retry Export.");
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = `${runId}${versionId ? `-${versionId.slice(0,12)}` : ''}.zip`; link.hidden = true;
  document.body.appendChild(link); link.click(); link.remove();
  // Allow the browser to consume the blob before releasing it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}


export interface PublishCreator { name: string; affiliation: string; website: string }
export interface PublishProgress { phase: "packaging" | "uploading" | "deploying" | "completed" | "failed"; uploadedBytes: number; totalBytes: number; error?: string }
export interface PublicationStatus { site: string; published: boolean; mayExist: boolean; inProgress: boolean; versionId?: string | null; publishedVersionId?: string | null; publishedVersionKnown?: boolean; creator?: PublishCreator; review?: {status?:string;publicState?:string;cleanupTarget?:string;reason?:string;submissions?:Array<{id:string;state:string;created:string;reason:string;entry:string}>}; receipt?: { projectId: string; previewUrl?: string; galleryUrl?: string; status?:string;publicState?:string;reason?:string }; progress?: PublishProgress }
export async function getPublicationStatus(runId: string): Promise<PublicationStatus> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/publish`, { cache: "no-store" }));
}
export async function publishProject(runId: string, creator: PublishCreator, overwriteConfirmed: boolean, versionId: string | null, newPublicationConfirmed = false): Promise<{ projectId: string; previewUrl?: string; galleryUrl?: string; status?:string;publicState?:string;reason?:string }> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true, creator, overwriteConfirmed, versionId, newPublicationConfirmed }) }));
}

export interface PortfolioResult { versionId?: string; path: string; filename: string; pages: number; bytes: number; selected: number; warnings: string[]; sha256: string }
export async function downloadPortfolio(runId: string, versionId?: string): Promise<PortfolioResult> {
  const result: PortfolioResult = await parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/portfolio${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ""}`, { method: "POST" }));
  if (versionId && result.versionId !== versionId) throw new Error("PDF version mismatch. Please update the server and retry.");
  const response = await fetch(`/assets/${result.path.split("/").map(encodeURIComponent).join("/")}`);
  if (!response.ok || !response.headers.get("content-type")?.startsWith("application/pdf")) throw new Error("PDF download failed");
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(value => value.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== result.bytes || digest !== result.sha256) throw new Error("PDF download is incomplete or changed. Please retry.");
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a"); link.href = url; link.download = result.filename; link.hidden = true;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return result;
}

export async function listProjectFiles(runId: string): Promise<import('./types').ProjectFile[]> {
  return conditionalGet(`/api/runs/${encodeURIComponent(runId)}/files`);
}
export function projectFileUrl(runId: string, fileId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/files/content?id=${encodeURIComponent(fileId)}`;
}

export async function getReferenceArticle(runId: string, fileId: string, signal: AbortSignal, refresh = false): Promise<import('./types').ReferenceArticle> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/references/read?id=${encodeURIComponent(fileId)}${refresh ? '&refresh=1' : ''}`, { signal, cache: 'no-store' }));
}

export async function uploadCanvasMedia(runId: string, file: File, options?: { signal: AbortSignal; onProgress: (fraction: number) => void }): Promise<void> {
  if (options) {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      const finish = (error?: Error) => { options.signal.removeEventListener('abort', abort); error ? reject(error) : resolve(); };
      xhr.open('POST', `/api/runs/${encodeURIComponent(runId)}/media?name=${encodeURIComponent(file.name)}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = event => { if (event.lengthComputable) options.onProgress(event.loaded / event.total); };
      xhr.onload = () => {
        if (xhr.status === 401) window.dispatchEvent(new Event('cloud-session-expired'));
        let code = 'Upload failed / 上传失败'; try { const data = JSON.parse(xhr.responseText); code = cloudMessage(data.code || data.error || code); } catch {}
        finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new Error(code));
      };
      xhr.onerror = () => finish(new Error('Upload failed. Check your connection. / 上传失败，请检查网络。'));
      xhr.onabort = () => finish(new Error('Upload cancelled / 上传已取消'));
      options.signal.addEventListener('abort', abort, {once:true});
      if (options.signal.aborted) { finish(new Error('Upload cancelled / 上传已取消')); return; }
      xhr.send(file);
    });
    return;
  }
  await parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }));
}

export async function renameProjectMedia(runId: string, id: string, title: string): Promise<void> {
  await parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media/name`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title }) }));
}

export interface ImageEditSettings { enabled: boolean; configured: boolean; model: string; size: string }
export async function getImageEditSettings(runId: string): Promise<ImageEditSettings> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media/edit`, { cache: 'no-store' }));
}
export async function editProjectImage(runId: string, id: string, prompt: string, signal: AbortSignal, sizeOptions?: EditSizeOptions): Promise<import('./types').ProjectFile> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media/edit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, prompt, sizeOptions }), signal }));
}

export interface EditorTask {
  id: string; prompt: string; originalPrompt?: string; activity?: EditAttempt[]; source: 'canvas' | 'natural-language'; inputIds: string[];
  size?: string; sizeSource?: 'user' | 'base-image' | 'first-input'; baseImageId?: string;
  promptNodeId?: string; upstream?: Array<{ nodeId: string; fileId: string; taskId?: string }>;
  status: 'submitted' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  attempt: number; createdAt: string; completedAt?: string; output?: import('./types').ProjectFile; outputAvailable?: boolean; error?: string;
}
export async function listEditorTasks(runId: string): Promise<EditorTask[]> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/editor`));
}
export async function submitEditorTask(runId: string, task: Pick<EditorTask, 'id' | 'prompt' | 'originalPrompt' | 'source' | 'inputIds' | 'promptNodeId' | 'upstream'>): Promise<EditorTask> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/editor`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(task) }));
}
export async function editorTaskAction(runId: string, id: string, action: 'cancel' | 'retry'): Promise<EditorTask> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/editor/${encodeURIComponent(id)}/${action}`, { method: 'POST' }));
}

export interface EditSizeOptions { target?: {width:number;height:number}; confirmConflict?: boolean; acceptAdaptation?: boolean }
export interface EditSizePlan { sourceDimensions: {width:number;height:number}; targetDimensions: {width:number;height:number}; requestSize: string; capabilitiesKnown: boolean; conflict: boolean; adapted: boolean }
export async function planImageEdit(runId:string,id:string,prompt:string,sizeOptions:EditSizeOptions,signal:AbortSignal):Promise<EditSizePlan> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media/edit/plan`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,prompt,sizeOptions}),signal}));
}
export async function finalizeImageEdit(runId:string,editId:string,method:'scale'|'crop'|'pad'):Promise<import('./types').ProjectFile> {
  return parse(await fetch(`/api/runs/${encodeURIComponent(runId)}/media/edit/finalize`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({editId,method})}));
}

export interface SolutionVersion {
  id: string;
  runId: string;
  title: string;
  createdAt: string;
  parentIds: string[];
  coverPath: string;
  heroId?: string;
  designPath: string;
  showcasePath: string;
  exhibitionPath?: string;
  images: Array<{ id: string; path: string }>;
  videos?: Array<{ id: string; path: string; title: string; posterPath?: string }>;
  works?: Array<{ id: string; section: string; role: string }>;
}

export interface MaterialEditInput {
  mode: 'integrate' | 'replace';
  fileIds: string[];
  section?: string;
  targetId?: string;
}

export interface SolutionTaskInput {
  materialEdit?: MaterialEditInput;
  id: string;
  parentIds: string[];
  prompt: string;
  originalPrompt?: string;
  operation: 'revise' | 'append' | 'recompose' | 'replace' | 'fuse' | 'split';
  outputCount: number;
  replacement?: string;
  sourceNotes: string[];
  promptNodeId: string;
}

export interface SolutionTask extends SolutionTaskInput {
  outputIds: string[];
  createdAt?: string;
  activity?: EditAttempt[];
  status: 'waiting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  phase?: string;
  completed?: number;
  imageProgress?: SolutionImageProgress;
  error?: string;
}

const solutionEndpoint = (runId: string, endpoint: string) => `/api/runs/${encodeURIComponent(runId)}/${endpoint}`;
export const listSolutionVersions = (runId: string) => conditionalGet<SolutionVersion[]>(solutionEndpoint(runId, 'versions'));
export const getFinalSolution = async (runId: string) =>
  parse<{ versionId: string | null }>(await fetch(solutionEndpoint(runId, 'final-solution'), { cache: 'no-store' }));
export const selectFinalSolution = async (runId: string, versionId: string) =>
  parse<{ versionId: string }>(await fetch(solutionEndpoint(runId, 'final-solution'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versionId }) }));
export const solutionFileUrl = (version: SolutionVersion, path: string) =>
  solutionEndpoint(version.runId, `versions/${encodeURIComponent(version.id)}/files/${path.split('/').map(encodeURIComponent).join('/')}`);
export const classifySolutionIntent = async (runId: string, prompt: string, candidates: SolutionTaskInput['operation'][], sources: string[]) =>
  parse<{ candidates: SolutionTaskInput['operation'][] }>(await fetch(solutionEndpoint(runId, 'solution-intent'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, candidates, sources }),
    signal: AbortSignal.timeout(15000),
  }));
export const listSolutionTasks = async (runId: string) => parse<SolutionTask[]>(await fetch(solutionEndpoint(runId, 'solution-tasks')));
export const submitSolutionTask = async (runId: string, input: SolutionTaskInput) =>
  parse<SolutionTask>(await fetch(solutionEndpoint(runId, 'solution-tasks'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
export const solutionTaskAction = async (runId: string, id: string, action: 'cancel' | 'retry') =>
  parse<SolutionTask>(await fetch(solutionEndpoint(runId, `solution-tasks/${encodeURIComponent(id)}/${action}`), { method: 'POST' }));
