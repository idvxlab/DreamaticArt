import type { CloudUser } from './cloud-store.js';
import type { ModelUsage } from "@dreamatic/project-data";
import { randomBytes, randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { lstat, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { Readable } from "node:stream";
import { prepareProjectExport } from "./project-export.js";
import { getFinalSolutionId } from "./solution-versions.js";

export interface Creator { name: string; affiliation: string; website: string }
export const DEFAULT_SITE_URL = "https://www.dreamatic.art/";
export const PUBLISH_MAX_BYTES = 128 * 1024 * 1024;
export function normalizeCreator(input: unknown, websiteMax = 500): Creator {
  if (!input || typeof input !== "object" || Array.isArray(input)) input = {};
  const record = input as Record<string, unknown>;
  const field = (key: string, limit: number) => {
    if (record[key] !== undefined && typeof record[key] !== "string") throw new Error(`Creator ${key} must be text`);
    const value = String(record[key] ?? "").trim();
    if (value.length > limit) throw new Error(`Creator ${key} is too long`);
    return value;
  };
  const creator = { name: field("name", 80), affiliation: field("affiliation", 160), website: field("website", websiteMax) };
  if (creator.website) {
    const url = new URL(creator.website);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error("Creator website must be an HTTP(S) URL without credentials");
  }
  return creator;
}
export function publicationEndpoint(site: string): URL {
  if (!site.trim()) throw new Error("Set the DreamaticSite URL in Settings → System parameters before publishing");
  const url = new URL(site);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) throw new Error("DreamaticSite must be an HTTPS origin (HTTP is allowed only for localhost development)");
  return new URL("/api/gallery/publish", url);
}
export interface PublicationReceipt { projectId: string; previewUrl?: string; galleryUrl?: string; submissionId?: string; status?: string; publicState?: string; reason?: string; approvedSubmissionId?: string | null; pendingSubmissionId?: string | null }
export interface PublishProgress { phase: "packaging" | "uploading" | "deploying" | "completed" | "failed"; uploadedBytes: number; totalBytes: number; error?: string }
interface SavedPublication { submissionVersions?: Record<string, string | null>; deliveryAttempted?: boolean; publicationId: string; updateToken: string; creator?: Creator; receipt?: PublicationReceipt; publishedAt?: string; versionId?: string | null }
const active = new Map<string, PublishProgress>();
async function publicationFile(workspaceDir: string, runId: string): Promise<string> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(runId)) throw new Error("Invalid run id");
  const root = await realpath(join(workspaceDir, "runs"));
  const run = await realpath(join(root, runId));
  if (!run.startsWith(root + sep)) throw new Error("Invalid run path");
  const privateDir = join(run, ".performance");
  await mkdir(privateDir, { recursive: true });
  if (!(await realpath(privateDir)).startsWith(run + sep)) throw new Error("Invalid publication storage path");
  const path = join(privateDir, "publications.json");
  if (await lstat(path).then(info => info.isSymbolicLink()).catch(error => { if (error.code === "ENOENT") return false; throw error; })) throw new Error("Publication storage must not be a symbolic link");
  return path;
}
async function records(path: string): Promise<Record<string, SavedPublication>> {
  return readFile(path, "utf8").then(JSON.parse).catch(error => { if (error.code === "ENOENT") return {}; throw error; });
}
async function saveRecords(path: string, value: Record<string, SavedPublication>): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temporary, path);
}
function validatedPreview(value: unknown, endpoint: URL, projectId: string): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(`/gallery-assets/${encodeURIComponent(projectId)}/`) || value.includes('\\')) return undefined;
  const url = new URL(value, endpoint.origin);
  if (url.origin !== endpoint.origin || !url.pathname.startsWith(`/gallery-assets/${encodeURIComponent(projectId)}/`) || url.search || url.hash) return undefined;
  return url.href;
}
export function publicationInProgress(): boolean {
  return [...active.values()].some(progress => !["completed", "failed"].includes(progress.phase));
}
export async function publicationStatus(workspaceDir: string, runId: string, site: string, identity?: { cookie: string }) {
  const endpoint = publicationEndpoint(site), path = await publicationFile(workspaceDir, runId);
  const ledger = await records(path);
  const saved = ledger[endpoint.origin];
  // Authenticated submission state is authoritative; absence from the public list is not failure.
  let publishedVersion: {publishedVersionId?: string | null; publishedVersionKnown?: boolean} = {};
  let review: {status?:string;publicState?:string;reason?:string;submissions?:Array<{id:string;state:string;created:string;reason:string}>} | undefined;
  if (identity && saved && (!active.get(path)||['completed','failed'].includes(active.get(path)!.phase))) {
    const response = await fetch(new URL('/api/gallery/submissions/published-' + saved.publicationId.toLowerCase(), endpoint.origin), {
      headers:{Cookie:identity.cookie,'X-Art-Service-Token':process.env.DREAMATIC_AUTH_SERVICE_TOKEN ?? ''}, redirect:'error',signal:AbortSignal.timeout(10000)});
    if (response.ok) {
      const value = await response.json();review=value;
      if (value.projectId !== 'published-' + saved.publicationId.toLowerCase()) throw new Error('Invalid publication identity');
      // The saved version belongs to the most recent submitted snapshot, not
      // necessarily the approved version when an update is still under review.
      saved.submissionVersions ??= {};
      if (saved.receipt?.submissionId) saved.submissionVersions[saved.receipt.submissionId] = saved.versionId ?? null;
      if (value.submissionId) saved.submissionVersions[value.submissionId] = saved.versionId ?? null;
      const approved = value.approvedSubmissionId;
      if (approved) publishedVersion = {publishedVersionKnown:false};
      if (typeof approved === 'string' && Object.hasOwn(saved.submissionVersions, approved)) publishedVersion = {publishedVersionId:saved.submissionVersions[approved] ?? null,publishedVersionKnown:true};
      else if (approved === undefined && value.status === 'approved') publishedVersion = {publishedVersionId:saved.versionId ?? null,publishedVersionKnown:true};
      const publicLink = value.publicState === 'published' ? validatedPreview(value.previewUrl, endpoint, value.projectId) : undefined;
      saved.receipt={projectId:value.projectId,status:value.status,publicState:value.publicState,reason:value.reason,submissionId:value.submissionId,approvedSubmissionId:approved,pendingSubmissionId:value.pendingSubmissionId,...(publicLink?{previewUrl:publicLink}:{} )};
      await saveRecords(path,ledger);
    } else if(response.status===404) { review={status:'unregistered',publicState:'unregistered',reason:'Submission status is not registered. Contact an administrator if this is a historical publication.'}; } else throw new Error('Publication status is temporarily unavailable');
  }
  const progress = active.get(path);
  return { site: endpoint.origin, published: Boolean(review?.status!=='unregistered' && saved?.receipt && (!saved.receipt.status || (saved.receipt.publicState==='published' && Boolean(saved.receipt.approvedSubmissionId || saved.receipt.status==='approved')))), ...(review ? {review}: {}), ...publishedVersion, mayExist: Boolean(saved && (saved.receipt || saved.deliveryAttempted !== false)), creator: saved?.creator, receipt: saved?.receipt, versionId: saved?.versionId ?? null, publishedAt: saved?.publishedAt, inProgress: Boolean(progress && !["completed", "failed"].includes(progress.phase)), ...(progress ? { progress } : {}) };
}
export async function publishProject(workspaceDir: string, runId: string, input: unknown, site: string, modelConfig: NodeJS.ProcessEnv = process.env, identity?: { user: CloudUser & { website?: string }; cookie: string }): Promise<PublicationReceipt> {
  const args = input && typeof input === "object" ? input as Record<string, unknown> : {};
  if (args.confirmed !== true) throw new Error("Confirm public publication before uploading");
  if (modelConfig.DREAMATIC_MODE === 'cloud' && !identity) throw new Error('Cloud publication requires a signed-in user');
  const endpoint = publicationEndpoint(site);
  if (identity && (endpoint.origin !== new URL(modelConfig.DREAMATIC_PUBLIC_ORIGIN ?? '').origin || !modelConfig.DREAMATIC_AUTH_SERVICE_TOKEN || !identity.cookie)) throw new Error('Authenticated cloud publication must use the trusted cloud site');
  const path = await publicationFile(workspaceDir, runId);
  const previousProgress = active.get(path);
  if (previousProgress && !["completed", "failed"].includes(previousProgress.phase)) throw new Error("This project is already being published; wait for completion");
  const progress: PublishProgress = { phase: "packaging", uploadedBytes: 0, totalBytes: 0 };
  active.set(path, progress);
  let uploadStream: Readable | undefined;
  let archive: Awaited<ReturnType<typeof prepareProjectExport>> | undefined;
  try {
    const versionId = await getFinalSolutionId(workspaceDir, runId);
    if (args.versionId !== undefined && args.versionId !== versionId) throw new Error("The final solution changed. Reopen Preview before publishing.");
    if (!versionId) {
      const manifest = JSON.parse(await readFile(join(dirname(dirname(path)), "artifacts/artifact-manifest.json"), "utf8"));
      const imageDeliverables = Array.isArray(manifest.artifacts) ? manifest.artifacts.filter((item: { method?: string; path?: string }) => ["image_generate", "image_edit"].includes(item.method ?? "") && typeof item.path === "string" && /^artifacts\/(?!.*(?:^|\/)\.\.(?:\/|$)).+\.(png|jpe?g|webp|gif)$/i.test(item.path)) : [];
      const hasImages = (await Promise.all(imageDeliverables.map((item: { path: string }) => stat(join(dirname(dirname(path)), item.path)).then(info => info.isFile() && info.size > 0).catch(() => false)))).some(Boolean);
      if (!hasImages && (manifest.presentation?.mode === "html" || manifest.htmlEntries?.length || manifest.artifacts?.some((item: { method?: string }) => item.method === "html_generate"))) {
        throw new Error("HTML UX/UI projects cannot currently be published to the official Gallery");
      }
    }
    const saved = await records(path);
    const previous = saved[endpoint.origin];
    if (previous && (previous.receipt || previous.deliveryAttempted !== false) && args.overwriteConfirmed !== true) throw new Error("This project may already be published. Reopen Publish and confirm replacement.");
    const creator = normalizeCreator(identity ? { name: identity.user.name, affiliation: '', website: identity.user.website ?? '' } : args.creator, identity ? 2048 : 500);
    // Allocate independently of user input, names, locations, clocks and run ids.
    // Persist this cryptographic UUID so legitimate replacements keep their identity.
    if(previous?.receipt?.publicState==='deleted' && args.newPublicationConfirmed!==true) throw new Error('Confirm a new publication identity after deletion');
    const fresh = previous?.receipt?.publicState==='deleted';
    const publicationId = fresh ? randomUUID() : previous?.publicationId ?? randomUUID();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publicationId)) throw new Error("Invalid publication id");
    const current: SavedPublication = { deliveryAttempted: false, ...(fresh ? {} : previous), publicationId, updateToken: (!fresh ? previous?.updateToken : undefined) ?? randomBytes(32).toString("hex"), creator };
    // Save the stable private capability before network I/O: lost responses can be retried.
    saved[endpoint.origin] = current;
    await saveRecords(path, saved);
    const reasoning = ["orchestrator", "researcher", "designer", "reviewer", "builder"].flatMap(role => {
      const model = (modelConfig[`DREAMATIC_MODEL_${role.toUpperCase()}`] || modelConfig.DREAMATIC_MODEL || "").trim();
      return model ? [{ model, provider: modelConfig.DREAMATIC_PROVIDER_NAME || "", role, source: "publication_config_fallback" }] : [];
    });
    const modelFallback: ModelUsage = { schemaVersion: 1, reasoning, generation: [{ model: modelConfig.DREAMATIC_IMAGE_MODEL ?? "gpt-image-1", provider: "", source: "publication_config_fallback" }] };
    archive = await prepareProjectExport(workspaceDir, runId, { publication: { schemaVersion: 1, publicationId, creator, overwrite: args.overwriteConfirmed === true }, modelFallback, ...(versionId ? { versionId } : {}) });
    const size = (await stat(archive.path)).size;
    if (size > PUBLISH_MAX_BYTES) throw new Error("Publication ZIP exceeds the 128 MB upload limit");
    progress.totalBytes = size; progress.phase = "uploading";
    const blob = await openAsBlob(archive.path, { type: "application/zip" });
    async function* upload() {
      for await (const chunk of Readable.fromWeb(blob.stream() as import("node:stream/web").ReadableStream)) {
        progress.uploadedBytes += chunk.length;
        yield chunk;
      }
      if (progress.phase === "uploading") progress.phase = "deploying";
    }
    uploadStream = Readable.from(upload());
    const init = { method: "POST", redirect: "error", headers: { "Content-Type": "application/zip", "Content-Length": String(size), "X-Dreamatic-Publish-Token": current.updateToken, "X-Dreamatic-Publication-Id": current.publicationId, ...(identity ? { "X-Art-Service-Token": modelConfig.DREAMATIC_AUTH_SERVICE_TOKEN!, Cookie: identity.cookie } : {}) }, body: Readable.toWeb(uploadStream) as unknown as ReadableStream<Uint8Array>, duplex: "half", signal: AbortSignal.timeout(300_000) } as RequestInit & { duplex: "half" };
    current.deliveryAttempted = true;
    await saveRecords(path, saved);
    const response = await fetch(endpoint, init);
    const value = await response.json().catch(() => undefined);
    if (!response.ok) {
      // A rejected request did not deploy. Preserve known previous publications,
      // but do not turn a new 429/validation rejection into an overwrite warning.
      if (!current.receipt && [400, 413, 415, 422, 429].includes(response.status)) {
        current.deliveryAttempted = false;
        await saveRecords(path, saved);
      }
      throw new Error(value?.error || `DreamaticSite upload failed (${response.status})`);
    }
    if (!value || typeof value.projectId !== 'string') throw new Error('Invalid submission receipt');
    let receipt: PublicationReceipt;
    if (typeof value.status==='string') {
      if(!['pending','approved','returned','blocked','unpublished','published','deleted','deleting','delete_failed','superseded'].includes(value.status))throw new Error('Invalid review state');
      receipt={projectId:value.projectId,status:value.status,publicState:value.publicState,submissionId:value.submissionId,reason:value.reason,approvedSubmissionId:value.approvedSubmissionId,pendingSubmissionId:value.pendingSubmissionId,...(value.publicState==='published'&&validatedPreview(value.previewUrl,endpoint,value.projectId)?{previewUrl:validatedPreview(value.previewUrl,endpoint,value.projectId)!}:{})};
    } else {
      if(typeof value.previewUrl!=='string'||!value.previewUrl.startsWith('/gallery-assets/')||typeof value.galleryUrl!=='string'||!value.galleryUrl.startsWith('/#gallery'))throw new Error('Invalid publication receipt');
      receipt={projectId:value.projectId,previewUrl:new URL(value.previewUrl,endpoint.origin).href,galleryUrl:new URL(value.galleryUrl,endpoint.origin).href};
    }
    saved[endpoint.origin] = { ...current, submissionVersions: {...current.submissionVersions,...(receipt.submissionId?{[receipt.submissionId]:versionId}:{})}, receipt, versionId, publishedAt: new Date().toISOString() };
    await saveRecords(path, saved);
    progress.uploadedBytes = size; progress.phase = "completed";
    return receipt;
  } catch (error) {
    progress.phase = "failed"; progress.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    uploadStream?.destroy();
    await archive?.cleanup();
    setTimeout(() => { if (active.get(path) === progress) active.delete(path); }, 600_000).unref();
  }
}
