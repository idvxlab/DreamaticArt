import { LocalWorkspaceActions } from './components/LocalWorkspaceActions';
import { assertCloudAllowance, cloudEnabled, cloudAccount } from './cloud-client';
import { UpdateNotice } from './components/Updates';
import { versionFiles } from './version-files';
import { PROJECT_CATEGORIES, projectClassification } from '@dreamatic/project-data/project-classification';
import { usePublication } from "./publication-state";
import { useI18n } from "./i18n";
import { Upload, PanelLeftClose, PanelLeftOpen, PanelLeft, RefreshCw, Layers3, Images } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ProjectBusyDialog } from './components/ProjectBusyDialog';
import type { BlockingOperation } from './cloud-client';
import { abortSession, createSession, deleteRun, getHealth, getRuntimeConfig, getWorkflow, getRun, listRunAssets, listAssets, listRuns, listSessions, renameRun, saveRuntimeConfig, streamPrompt, streamWorkflow, type HealthView, type PromptEvent, type RuntimeConfig } from "./api";
import { AgentPanel, type PendingImage } from "./components/AgentPanel";
import { getFinalSolution, listSolutionVersions, selectFinalSolution, type SolutionVersion } from './api';
import { SolutionVersions } from './components/SolutionVersions';
import { Canvas } from "./components/Canvas";
import { Showcase } from "./components/Showcase";
import { ProjectOverview } from "./components/ProjectOverview";
import { DocumentViewer } from "./components/DocumentViewer";
import { WorkspaceFileList } from "./components/WorkspaceFileList";
import { mediaKind } from './canvas-media';
import { useToolPanelWidth } from "./use-tool-panel-width";
import { useProjectFiles } from "./project-files";
import { Sidebar } from "./components/Sidebar";
import { SettingsModal } from "./components/SettingsModal";
import type { Asset, ClarificationRequest, RunView, SessionView, TimelineItem, WorkflowEvent, ProjectFile, WorkbenchView } from "./types";
import { applyWorkflowStreamEvent } from "./workflow-live";
import { clarificationFromToolResult } from "../../../packages/project-data/src/clarification";

function eventName(event: Record<string, unknown>): string {
  return typeof event.type === "string" ? event.type : "agent_event";
}

const LIVE_TOOL_LABELS: Record<string, string> = {
  ask_user: "Clarifying the brief",
  run_init: "Creating the design project",
  todo_write: "Planning the workflow",
  spawn_agent: "Starting a specialist agent",
  design_bus_read: "Reading workflow context",
  set_project_classification: "Classifying project",
  design_bus_post: "Updating workflow progress",
  artifact_lint: "Checking design deliverables",
  export_package: "Preparing the final preview",
};

function liveToolLabel(name: string): string {
  return LIVE_TOOL_LABELS[name] ?? name.replaceAll("_", " ").replace(/^./u, (letter) => letter.toUpperCase());
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}


export function App() {
  const { t } = useI18n();
  const initialized = useRef(false);
  const workspaceReady = useRef(false);
  const selectionEpoch = useRef(0);
  const promptRequests = useRef(new Map<string, symbol>());
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [selection, setSelection] = useState<{ runId?: string | undefined; sessionId?: string | undefined }>({});
  const selectedView = useRef(selection);
  selectedView.current = selection;
  const activateSelection = (next: typeof selection) => { selectedView.current = next; setSelection(next); };
  const activeId = selection.sessionId;
  const activeRunId = selection.runId;
  const [runs, setRuns] = useState<RunView[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [workflow, setWorkflow] = useState<WorkflowEvent[]>([]);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const textBuffer = useRef("");
  const textTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resetStreamingText = () => { if (textTimer.current) clearTimeout(textTimer.current); textTimer.current = undefined; textBuffer.current = ""; setStreamingText(""); };
  const appendStreamingText = (delta: string) => {
    textBuffer.current += delta;
    if (!textTimer.current) textTimer.current = setTimeout(() => { const text = textBuffer.current; textBuffer.current = ""; textTimer.current = undefined; setStreamingText((current) => current + text); }, 60);
  };
  useEffect(() => () => { if (textTimer.current) clearTimeout(textTimer.current); }, []);
  const [runningSessions, setRunningSessions] = useState<Set<string>>(new Set());
  const [stoppingSessions, setStoppingSessions] = useState<Set<string>>(new Set());
  const stopping = Boolean(activeId && stoppingSessions.has(activeId));
  const [pendingAgentStatus, setPendingAgentStatus] = useState<string>();
  const [liveClarification, setLiveClarification] = useState<{ sessionId: string; request: ClarificationRequest }>();
  const [answeredClarificationId, setAnsweredClarificationId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [connectionError, setConnectionError] = useState<string>();
  const [health, setHealth] = useState<HealthView>();
  const [panelOpen, setPanelOpen] = useState(true);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<WorkbenchView>('overview');
  const [previewEntry, setPreviewEntry] = useState<string>();
  const [previewSolution, setPreviewSolution] = useState<SolutionVersion>();
  const [fileSelection, setFileSelection] = useState<{ runId?: string; items: Partial<Record<WorkbenchView, string>> }>({ items: {} });
  const toolVisible = view === 'preview' ? previewPanelOpen : panelOpen;
  const setToolOpen = (open: boolean) => view === 'preview' ? setPreviewPanelOpen(open) : setPanelOpen(open);
  const conversationView = view === 'overview' || view === 'preview';
  const [projectPanelOpen, setProjectPanelOpen] = useState(() => {
    try { return !window.dreamaticCloudDesktop || localStorage.getItem(`desktop-sidebar:${cloudAccount?.id}`) !== 'closed'; } catch { return true; }
  });
  useEffect(() => { if (window.dreamaticCloudDesktop && cloudAccount) { try { localStorage.setItem(`desktop-sidebar:${cloudAccount.id}`, projectPanelOpen ? 'open' : 'closed'); } catch {} } }, [projectPanelOpen]);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const toolPanel = useToolPanelWidth(shellRef, projectPanelOpen);
  const navigationVisible = toolPanel.viewportWidth >= 1280 ? projectPanelOpen : navigationOpen;
  function toggleNavigation() {
    if (toolPanel.viewportWidth >= 1280) setProjectPanelOpen(open => !open);
    else {
      setNavigationOpen(open => !open);
      if (toolPanel.viewportWidth <= 900) setToolOpen(false);
    }
  }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig>();
  const [notice, setNotice] = useState<string>();

  const active = useMemo(() => sessions.find((session) => session.id === activeId), [sessions, activeId]);
  const activeRun = useMemo(() => runs.find((run) => run.id === activeRunId), [runs, activeRunId]);
  const publication = usePublication(activeRun?.id);
  const agentRunning = Boolean(activeId && runningSessions.has(activeId)) || Boolean(active?.running);
  const projectFiles = useProjectFiles(activeRunId, agentRunning);
  const [canvasAdd, setCanvasAdd] = useState<{ runId: string; fileId: string; nonce: string }>();
  const [solutionAdd, setSolutionAdd] = useState<{ runId: string; versionId: string; nonce: string }>();
  const [editorLibrary, setEditorLibrary] = useState<'versions' | 'assets'>('versions');
  const [versionState, setVersionState] = useState<{ runId?: string; versions: SolutionVersion[]; loading?: boolean; error?: boolean }>({ versions: [] });
  const [finalState, setFinalState] = useState<{ runId: string; versionId?: string | null; saving?: boolean; error?: string }>();
  const finalRequest = useRef(0);
  const finalSolution = finalState?.runId === activeRunId ? finalState : undefined;
  const publicationLabel = !activeRun ? "No project" : publication.error ? "Publication status unavailable" : !publication.status ? "Checking publication…" : publication.status.inProgress ? "Publishing…" : publication.status.published ? (finalSolution?.versionId !== undefined && ((Object.hasOwn(publication.status,'publishedVersionId') ? publication.status.publishedVersionId : publication.status.versionId) ?? null) !== finalSolution.versionId ? "Another version is published" : "Published") : publication.status.mayExist ? "Publication unconfirmed" : "Not published";
  const refreshFinalSolution = useCallback(() => {
    if (!activeRunId) return;
    const request = ++finalRequest.current;
    void getFinalSolution(activeRunId).then(({ versionId }) => {
      if (request === finalRequest.current) setFinalState({ runId: activeRunId, versionId });
    }).catch(error => {
      if (request === finalRequest.current) setFinalState({ runId: activeRunId, error: error.message });
    });
  }, [activeRunId]);
  async function chooseFinalSolution(version: SolutionVersion) {
    if (!activeRunId || version.runId !== activeRunId || finalSolution?.saving) return;
    const request = ++finalRequest.current;
    setFinalState({ runId: activeRunId, versionId: finalSolution?.versionId, saving: true });
    try {
      const { versionId } = await selectFinalSolution(activeRunId, version.id);
      if (request === finalRequest.current) setFinalState({ runId: activeRunId, versionId });
    } catch (error) {
      if (request === finalRequest.current) setFinalState({ runId: activeRunId, versionId: finalSolution?.versionId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  useEffect(() => {
    refreshFinalSolution();
    return () => { finalRequest.current++; };
  }, [refreshFinalSolution]);
  const versionRequest = useRef(0);
  const refreshVersions = useCallback(() => {
    if (!activeRunId) return;
    const request = ++versionRequest.current;
    setVersionState(current => current.runId === activeRunId ? current : { runId: activeRunId, versions: [], loading: true });
    void listSolutionVersions(activeRunId).then(versions => {
      if (request === versionRequest.current) setVersionState({ runId: activeRunId, versions });
    }).catch(() => {
      if (request === versionRequest.current) setVersionState(current => ({ ...current, loading: false, error: true }));
    });
  }, [activeRunId]);
  useEffect(() => {
    if (['canvas', 'preview', 'context', 'assets'].includes(view)) refreshVersions();
    return () => { versionRequest.current++; };
  }, [view, refreshVersions, activeRun?.status]);
  const versions = versionState.runId === activeRunId ? versionState.versions : [];
  const [canvasVersionIds, setCanvasVersionIds] = useState<string[]>([]);
  const [canvasAssetScope, setCanvasAssetScope] = useState<'version' | 'project'>('version');
  const canvasSelectionKey = canvasVersionIds.join(':');
  useEffect(() => { setCanvasAssetScope('version'); }, [activeRunId, canvasSelectionKey]);
  const [assetScope, setAssetScope] = useState<'version' | 'project'>('version');
  const canvasVersion = versions.find(version => canvasVersionIds.length === 1 && version.id === canvasVersionIds[0]);
  const selectedSolution = versions.find(version => version.id === finalSolution?.versionId);
  const previewVersion = previewSolution?.runId === activeRunId ? previewSolution : undefined;
  function openSolutionPreview(version: SolutionVersion) {
    setPreviewSolution(version);
    setPreviewEntry(undefined);
    setPreviewPanelOpen(false);
    setView('preview');
  }
  useEffect(() => { setCanvasAdd(undefined); setSolutionAdd(undefined); setEditorLibrary('versions'); setCanvasVersionIds([]); setAssetScope('version'); }, [activeRunId]);
  const versionMedia = useMemo(() => versions.flatMap(version => versionFiles(version, 'assets')), [versions]);
  const canvasFiles = useMemo(() => [...projectFiles.files, ...versionMedia], [projectFiles.files, versionMedia]);
  const finalScoped = view === 'context' || (view === 'assets' && assetScope === 'version');
  const awaitingFinal = finalScoped && !finalSolution?.error && finalSolution?.versionId === undefined && versions.length > 0;
  const unavailableFinal = finalScoped && Boolean(finalSolution?.versionId && !selectedSolution);
  const sharedContext = projectFiles.files.filter(file => file.category === 'context' && !['design.md', 'showcase.md'].includes(file.path ?? file.id))
    .map(file => ({ ...file, group: 'Project context' }));
  const sectionFiles = view === 'context' && selectedSolution
    ? [...versionFiles(selectedSolution, 'context'), ...sharedContext]
    : view === 'assets' && selectedSolution && assetScope === 'version' ? versionFiles(selectedSolution, 'assets')
    : view === 'canvas' && canvasAssetScope === 'version' && canvasVersionIds.length ? (canvasVersion ? versionFiles(canvasVersion, 'assets') : [])
    : finalScoped && (awaitingFinal || unavailableFinal || finalSolution?.error) ? []
    : projectFiles.files.filter(file => file.category === (view === 'canvas' ? 'assets' : view) && (view !== 'canvas' || mediaKind(file)));
  const scopeLabel = view === 'canvas' ? canvasAssetScope === 'version' && canvasVersionIds.length
    ? canvasVersion?.title ?? t(canvasVersionIds.length > 1 ? 'Select one solution to view its assets.' : 'Version unavailable')
    : t('Project assets')
    : finalScoped && selectedSolution ? selectedSolution.title
    : view === 'assets' ? t('Project assets') : undefined;
  const selectedFileId = fileSelection.runId === activeRunId ? fileSelection.items[view] : undefined;
  const documentFile = sectionFiles.find(file => file.id === selectedFileId) ?? sectionFiles[0];
  function navigate(next: WorkbenchView, file?: ProjectFile) {
    setView(next); setNavigationOpen(false);
    if (next === 'preview') { if (!finalSolution?.saving) refreshFinalSolution(); setPreviewEntry(undefined); setPreviewSolution(undefined); if (view !== 'preview') setPreviewPanelOpen(false); }
    if (window.matchMedia('(max-width: 900px)').matches && file) setPanelOpen(false);
    if (file) setFileSelection(current => ({ runId: activeRunId, items: { ...(current.runId === activeRunId ? current.items : {}), [next]: file.id } }));
  }
  const pendingClarification = liveClarification && liveClarification.sessionId === activeId ? liveClarification.request : active?.pendingClarification;
  const visibleClarification = pendingClarification?.id === answeredClarificationId ? undefined : pendingClarification;
  const visibleAssets = useMemo(
    () => activeRunId ? assets.filter((asset) => asset.path.startsWith(`runs/${activeRunId}/`)) : assets,
    [activeRunId, assets],
  );

  useEffect(() => {
    if (cloudEnabled) window.dispatchEvent(new CustomEvent('cloud-workspace-status', {detail:Boolean(connectionError)}));
    return () => { if (cloudEnabled) window.dispatchEvent(new CustomEvent('cloud-workspace-status', {detail:false})); };
  }, [connectionError]);
  const workspaceLoading = useRef(false);
  const loadWorkspace = useCallback(async () => {
    if (workspaceLoading.current) return;
    workspaceLoading.current = true;
    setLoading(true);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const [existing, loadedRuns, initialAssets, runtimeHealth] = await Promise.all([listSessions(), listRuns(), listAssets(), getHealth()]);
        const next = existing;
        const existingRuns = loadedRuns;
        setSessions(next);
        setRuns(existingRuns);
        setSelection(current => {
          let recent: string | null = null;
          try { if (window.dreamaticCloudDesktop && cloudAccount) recent = localStorage.getItem(`desktop-recent:${cloudAccount.id}`); } catch {}
          const run = existingRuns.find(run => run.id === current.runId) ?? existingRuns.find(run => run.id === recent) ?? existingRuns[0];
          const session = next.find(session => session.id === current.sessionId && (session.projectId === run?.id || session.id === run?.sessionId))
            ?? next.find(session => session.id === run?.sessionId || session.projectId === run?.id);
          return { runId: run?.id, sessionId: session?.id };
        });
        setAssets(initialAssets);
        setHealth(runtimeHealth);
        setConnectionError(undefined);
        workspaceLoading.current = false;
        workspaceReady.current = true;
        setLoading(false);
        return;
      } catch (error) {
        if (attempt < 2) {
          await pause(1000 * 2 ** attempt);
          continue;
        }
        setConnectionError(error instanceof Error ? error.message : String(error));
      }
    }
    workspaceLoading.current = false;
    setLoading(false);
  }, []);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let timer: ReturnType<typeof setTimeout>;
    const epoch = selectionEpoch.current;
    const refresh = async () => {
      if (disposed || fetching) return;
      fetching = true;
      try {
        const results = await Promise.allSettled([
          listRuns(), activeRunId ? listRunAssets(activeRunId) : listAssets(), listSessions(),
          activeRunId ? getRun(activeRunId) : Promise.resolve(undefined), getHealth(),
        ]);
        if (disposed || epoch !== selectionEpoch.current) return;
        const [runResult, assetResult, sessionResult, detailResult, healthResult] = results;
        setHealth(healthResult.status === 'fulfilled' ? healthResult.value : undefined);
        if (runResult.status === 'rejected' || assetResult.status === 'rejected' || sessionResult.status === 'rejected' || detailResult.status === 'rejected' || healthResult.status === 'rejected') {
          if (runResult.status === 'fulfilled') setRuns(runResult.value);
          if (assetResult.status === 'fulfilled') setAssets(assetResult.value);
          if (sessionResult.status === 'fulfilled') setSessions(sessionResult.value);
          throw new Error('Some project data could not be synchronized. Retrying automatically.');
        }
        const nextRuns = runResult.value, nextAssets = assetResult.value, nextSessions = sessionResult.value;
        const detail = detailResult.status === 'fulfilled' ? detailResult.value : undefined;
        const recovering = !workspaceReady.current;
        setRuns(nextRuns.map((run) => run.id === detail?.id ? detail : run));
        setAssets(nextAssets);
        setSessions(nextSessions);
        setSelection(current => {
          const run = nextRuns.find(run => run.id === current.runId) ?? (current.runId || recovering ? nextRuns[0] : undefined);
          const session = run ? nextSessions.find(session => session.id === current.sessionId && (session.projectId === run.id || session.id === run.sessionId))
            ?? nextSessions.find(session => session.id === run.sessionId || session.projectId === run.id) : undefined;
          return { runId: run?.id, sessionId: session?.id };
        });
        workspaceReady.current = true;
        setConnectionError(undefined);
        setLoading(false);
      } catch (error) { if (!disposed && epoch === selectionEpoch.current) setConnectionError(error instanceof Error ? error.message : String(error)); }
      finally {
        fetching = false;
        if (!disposed) timer = setTimeout(() => void refresh(), document.hidden ? 60_000 : agentRunning ? 5_000 : 30_000);
      }
    };
    const wake = () => { clearTimeout(timer); void refresh(); };
    void refresh();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("cloud-reconnect", wake);
    window.addEventListener("online", wake);
    return () => { disposed = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener("cloud-reconnect", wake); window.removeEventListener("online", wake); };
  }, [activeId, activeRunId, agentRunning]);

  useEffect(() => {
    if (!activeRunId) {
      setWorkflow([]);
      return;
    }
    let disposed = false;
    setWorkflow([]);
    const epoch = selectionEpoch.current;
    const closeStream = streamWorkflow(activeRunId, (message) => {
      if (disposed || epoch !== selectionEpoch.current) return;
      if (message.type === "snapshot") setWorkflow(message.workflow);
      else {
        setPendingAgentStatus(undefined);
        if (message.event.type === "project_classified") {
          const classification = projectClassification(message.event.classification);
          if (classification) setRuns(current => current.map(run => run.id === activeRunId ? { ...run, classification } : run));
        }
        if (message.event.type === "project_renamed" && typeof message.event.title === "string") {
          const title = message.event.title;
          setRuns(current => current.map(run => run.id === activeRunId ? { ...run, title } : run));
        }
        if (message.event.type === "run_status" && typeof message.event.status === "string") {
          const status = message.event.status;
          setRuns(current => current.map(run => run.id === activeRunId ? { ...run, status } : run));
        }
        setWorkflow((current) => applyWorkflowStreamEvent(current, message.event));
      }
    });
    return () => {
      disposed = true;
      closeStream();
    };
  }, [activeRunId]);

  const [blockingProject, setBlockingProject] = useState<BlockingOperation>();
  useEffect(() => {
    const busy = (event: Event) => setBlockingProject((event as CustomEvent<BlockingOperation>).detail);
    window.addEventListener('cloud-project-busy', busy);
    return () => window.removeEventListener('cloud-project-busy', busy);
  }, []);

  useEffect(() => window.dreamaticCloudDesktop?.onCommand(action => {
    if (action === 'new-project' && !creating) void addSession();
    if (action === 'search') document.querySelector<HTMLInputElement>('.search-box input')?.focus();
  }));

  async function addSession() {
    if (creating) return;
    const epoch = selectionEpoch.current;
    setCreating(true);
    try {
      const session = await createSession();
      const nextRuns = await listRuns();
      setSessions((current) => [session, ...current]);
      setRuns(nextRuns);
      if (epoch !== selectionEpoch.current) return;
      selectionEpoch.current += 1;
      activateSelection({ runId: session.projectId, sessionId: session.id });
      setView("overview"); setPanelOpen(true); setPreviewEntry(undefined); setPreviewSolution(undefined); setFileSelection({ items: {} });
      setWorkflow([]);
      setTimeline([]);
      resetStreamingText();
      setLiveClarification(undefined);
      setAnsweredClarificationId(undefined);
      setPendingAgentStatus(undefined);
      setConnectionError(undefined);
    } catch (error) {
      if ((error as {code?:string}).code !== 'PROJECT_IN_PROGRESS') setConnectionError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  }

  async function renameProject(runId: string, title: string) {
    try {
      await renameRun(runId, title);
      setRuns((current) => current.map((run) => run.id === runId ? { ...run, title } : run));
      setNotice("Project renamed");
      window.setTimeout(() => setNotice(undefined), 2200);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function selectProject(runId: string) {
    if (window.dreamaticCloudDesktop && cloudAccount) { try { localStorage.setItem(`desktop-recent:${cloudAccount.id}`, runId); } catch {} }
    if (runId === activeRunId) {
      setNavigationOpen(false);
      return;
    }
    setPreviewEntry(undefined); setPreviewSolution(undefined); setFileSelection({ items: {} });
    const epoch = ++selectionEpoch.current;
    setWorkflow([]);
    setTimeline([]);
    resetStreamingText();
    setPendingAgentStatus(undefined);
    setLiveClarification(undefined);
    setAnsweredClarificationId(undefined);
    const project = runs.find((run) => run.id === runId);
    const linked = project?.sessionId ? sessions.find((session) => session.id === project.sessionId) : undefined;
    activateSelection({ runId, sessionId: linked?.id });
    if (!linked && project) {
      try {
        const session = await createSession(project.id, project.title);
        setSessions((current) => [session, ...current]);
        setRuns((current) => current.map((run) => run.id === project.id ? { ...run, sessionId: session.id } : run));
        if (epoch === selectionEpoch.current) activateSelection({ runId: project.id, sessionId: session.id });
      } catch (error) {
        if (epoch === selectionEpoch.current) setConnectionError(error instanceof Error ? error.message : String(error));
      }
    }
    setNavigationOpen(false);
  }

  async function deleteProject(runId: string) {
    try {
      await deleteRun(runId);
      const [nextRuns, nextAssets] = await Promise.all([listRuns(), listAssets()]);
      setRuns(nextRuns);
      setAssets(nextAssets);
      if (selectedView.current.runId === runId) { selectionEpoch.current += 1; resetStreamingText(); setTimeline([]); setPendingAgentStatus(undefined); activateSelection({ runId: nextRuns[0]?.id, sessionId: nextRuns[0]?.sessionId }); }
      setNotice("Project moved to local Trash");
      window.setTimeout(() => setNotice(undefined), 2600);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function openSettings() {
    if(cloudEnabled){setNotice(t("Cloud settings are managed in Administration"));return;}
    try {
      setRuntimeConfig(await getRuntimeConfig());
      setNavigationOpen(false);
      setSettingsOpen(true);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  }

  async function saveSettings(config: RuntimeConfig & { textApiKey?: string; searchApiKey?: string; imageApiKey?: string }) {
    const saved = await saveRuntimeConfig(config);
    setRuntimeConfig(saved);
    if (saved.applied?.portChanged) {
      const target = new URL(window.location.href); target.port = String(saved.applied.port);
      window.location.assign(target.href); return;
    }
    if (saved.applied?.workspaceChanged) { window.location.reload(); return; }
    setHealth(await getHealth());
    void publication.refresh();
    setSettingsOpen(false);
    setNotice("Settings saved and applied");
    window.setTimeout(() => setNotice(undefined), 2200);
  }

  function receive(item: PromptEvent) {
    if (item.type === "error") {
      setPendingAgentStatus(undefined);
      setTimeline((current) => [...current, { id: crypto.randomUUID(), kind: "error", label: t("Run failed"), detail: item.message }]);
      return;
    }
    if (item.type === "snapshot" && item.session) {
      setSessions((current) => current.map((session) => session.id === item.session?.id ? item.session : session));
      return;
    }
    if (!item.event) return;
    if (item.type === "workflow_event") {
      if (item.event.type === "project_classified") {
        const classification = projectClassification(item.event.classification);
        if (classification) setRuns(current => current.map(run => run.id === activeRunId ? { ...run, classification } : run));
      }
      if (item.event.type === "run_status" && typeof item.event.status === "string") {
        const status = item.event.status;
        setRuns(current => current.map(run => run.id === activeRunId ? { ...run, status } : run));
      }
      setPendingAgentStatus(undefined);
      setWorkflow(current => applyWorkflowStreamEvent(current, item.event!));
      return;
    }
    const scoped = Boolean(item.agent && item.invocationId);
    const event = item.event;
    const type = eventName(event);
    if (type === "message_update") {
      const update = event.assistantMessageEvent;
      if (update && typeof update === "object" && "type" in update && update.type === "text_delta" && "delta" in update && typeof update.delta === "string") {
        setPendingAgentStatus(undefined);
        if (!scoped) appendStreamingText(update.delta);
      }
      return;
    }
    if (type === "tool_execution_start") {
      setPendingAgentStatus(undefined);
      resetStreamingText();
      const label = typeof event.toolName === "string" ? event.toolName : t("Using tool");
      const id = String(event.toolCallId ?? crypto.randomUUID());
      setTimeline((current) => [...current, { id, kind: "tool", label, active: true }]);
      if (!scoped) setWorkflow((current) => current.some((entry) => entry.id === id) ? current : [...current, {
        id,
        kind: "tool",
        status: "running",
        actor: "Orchestrator",
        label: liveToolLabel(label),
        tool: label,
        at: new Date().toISOString(),
      }]);
    } else if (type === "tool_execution_end") {
      const id = String(event.toolCallId ?? "");
      if (event.toolName === "ask_user" && event.isError !== true && activeId) {
        const request = clarificationFromToolResult(event.result, id);
        if (request) setLiveClarification((current) => current?.sessionId === activeId ? current : { sessionId: activeId, request });
      }
      setTimeline((current) => current.map((entry) => entry.id === id ? { ...entry, active: false, kind: "result" } : entry));
      if (!scoped) setWorkflow((current) => current.map((entry) => entry.id === id ? {
        ...entry,
        status: event.isError === true ? "error" : "completed",
        endedAt: new Date().toISOString(),
      } : entry));
    }
  }

  function canSubmitInstruction() {
    // Let the authoritative server explain an existing reservation before a zero-balance warning.
    if (cloudEnabled && cloudAccount?.quota_reserved) return true;
    try { assertCloudAllowance(['waiting_for_user', 'waiting_for_images'].includes(activeRun?.status ?? '')); return true; } catch { return false; }
  }
  async function send(text: string, images: PendingImage[], presentation?: { userText?: string; waitingLabel?: string }, onAccepted?: () => void) {
    if (!activeId || !activeRun || promptRequests.current.has(activeId)) return;
    if (!canSubmitInstruction()) return;
    const sessionId = activeId, runId = activeRun.id;
    const requestId = Symbol(sessionId);
    promptRequests.current.set(sessionId, requestId);
    const ownsView = () => selectedView.current.runId === runId && selectedView.current.sessionId === sessionId && promptRequests.current.get(sessionId) === requestId;
    setRunningSessions(current => new Set(current).add(sessionId));
    resetStreamingText();
    const userText = presentation?.userText ?? text;
    const localMessageId = `local-user-${crypto.randomUUID()}`, localThoughtId = crypto.randomUUID();
    let accepted = false;
    setPendingAgentStatus(presentation?.waitingLabel ?? (activeRun?.status === "draft" ? "正在理解设计需求，并判断是否需要进一步澄清…" : "正在理解你的消息并决定下一步…"));
    setTimeline((current) => [...current, { id: localThoughtId, kind: "thought", label: userText, detail: images.length ? `${images.length} reference image${images.length > 1 ? "s" : ""}` : undefined }]);
    if (activeRunId) {
      const localMessage: WorkflowEvent = {
        id: localMessageId,
        kind: "message",
        status: "completed",
        actor: "User",
        label: t("You"),
        detail: userText,
        at: new Date().toISOString(),
      };
      setWorkflow((current) => [...current, localMessage]);
    }
    try {
      await streamPrompt(sessionId, text, images.map(({ name, data, mimeType }) => ({ name, data, mimeType })), item => {
        if (item.type === "snapshot" && item.session) setSessions(current => current.map(session => session.id === item.session?.id ? item.session : session));
        else if (ownsView()) receive(item);
      }, runId, () => { accepted = true; onAccepted?.(); });
      const [nextRuns, nextAssets, persistedWorkflow, detail] = await Promise.all([
        listRuns(),
        listRunAssets(runId),
        getWorkflow(runId),
        getRun(runId).catch(() => undefined),
      ]);
      if (!ownsView()) return;
      setRuns(nextRuns.map((run) => run.id === detail?.id ? detail : run));
      setAssets(nextAssets);
      if (persistedWorkflow) setWorkflow(persistedWorkflow);
    } catch (error) {
      if (ownsView() && !accepted) {
        setWorkflow(current => current.filter(event => event.id !== localMessageId));
        setTimeline(current => current.filter(event => event.id !== localThoughtId));
      }
      if (ownsView() && !["USER_BUSY", "RECOVERY_REQUIRED", "PROJECT_IN_PROGRESS"].includes((error as {code?:string}).code ?? "")) setTimeline((current) => [...current, { id: crypto.randomUUID(), kind: "error", label: t("Connection interrupted"), detail: error instanceof Error ? error.message : String(error) }]);
    } finally {
      if (ownsView()) { setPendingAgentStatus(undefined); resetStreamingText(); }
      if (promptRequests.current.get(sessionId) === requestId) {
        promptRequests.current.delete(sessionId);
        setRunningSessions(current => { const next = new Set(current); next.delete(sessionId); return next; });
      }
    }
  }

  async function stopAgent() {
    if (!activeId || !agentRunning || stopping) return;
    const sessionId = activeId;
    setStoppingSessions(current => new Set(current).add(sessionId));
    try {
      const result = await abortSession(sessionId);
      if (selectedView.current.sessionId === sessionId) setPendingAgentStatus(undefined);
      setNotice(result.interrupted ? "Stopping the current run…" : "The run has already stopped");
      window.setTimeout(() => setNotice(undefined), 2200);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    } finally {
      setStoppingSessions(current => { const next = new Set(current); next.delete(sessionId); return next; });
    }
  }

  function answerClarification(answers: Record<string, string>) {
    if (!visibleClarification) return;
    if (!canSubmitInstruction()) return;
    const response = visibleClarification.questions
      .map((question) => `${question.header}｜${question.question}\n${answers[question.id]?.trim() || "采用合理默认值"}`)
      .join("\n\n");
    setAnsweredClarificationId(visibleClarification.id);
    setLiveClarification(undefined);
    const answerMessage = `我的回答：\n\n${response}\n\n请据此继续。`;
    void send(answerMessage, [], {
      userText: answerMessage,
      waitingLabel: "正在整理你的答案，并规划接下来的设计工作流…",
    });
  }

  return (
    <><UpdateNotice /><div ref={shellRef} style={{ "--tool-width": `${toolPanel.width}px` } as CSSProperties} className={`app-shell ${toolPanel.dragging ? "resizing-tools" : ""} ${toolVisible ? "panel-open" : "panel-collapsed"} workbench-layout ${projectPanelOpen ? "sidebar-open" : "sidebar-collapsed"} ${navigationOpen ? "navigation-open" : ""}`}>
      <Sidebar
        view={view}
        onChangeView={navigate}
        runs={runs}
        activeRunId={activeRunId}
        onCreate={() => void addSession()}
        onSelectRun={(id) => { setNavigationOpen(false); void selectProject(id); }}
        onRenameRun={(id, title) => void renameProject(id, title)}
        onDeleteRun={(id) => void deleteProject(id)}
        onSettings={() => void openSettings()}
        creating={creating}
      />
      <section className="workspace">
        <header className="workspace-header">
          <div><div className="panel-controls" role="group" aria-label={t("Panel visibility")}>
            <button className="icon-button project-panel-toggle" aria-label={t(navigationVisible ? "Hide project panel" : "Show project panel")} title={t(navigationVisible ? "Hide project panel" : "Show project panel")} aria-controls="project-panel" aria-expanded={navigationVisible} onClick={toggleNavigation}>{navigationVisible ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}</button>
            <button className="icon-button tool-panel-toggle" aria-label={t(toolVisible ? "Hide tool panel" : "Show tool panel")} title={t(toolVisible ? "Hide tool panel" : "Show tool panel")} aria-controls="workbench-tools" aria-expanded={toolVisible} onClick={() => setToolOpen(!toolVisible)}><PanelLeft size={17} /></button>
          </div><span className="project-kicker">{t("Project")}</span><div className="project-heading"><h2>{activeRun?.title ?? active?.title ?? (loading ? t("Connecting…") : t("Design workspace"))}</h2>{activeRun?.classification && <span className="project-category-tags" aria-label={t("Project categories")}>{[activeRun.classification.primary, ...activeRun.classification.secondary].map(id => <span key={id}>{t(PROJECT_CATEGORIES.find(c => c.id === id)?.en ?? id)}</span> )}</span>}</div></div>
          <div className="header-actions"><span className="saved publication-status" role="status" title={t(publicationLabel)}><Upload size={14} /> {t(publicationLabel)}</span>{!cloudEnabled && <LocalWorkspaceActions runId={activeRunId} assetCount={visibleAssets.length} onError={message => { setNotice(message); window.setTimeout(() => setNotice(undefined), 5000); }}/>}</div>
        </header>
        <div className="workspace-content">
          {view === "overview" && <ProjectOverview run={activeRun} workflow={workflow} assets={visibleAssets} files={projectFiles.files} running={agentRunning} pending={pendingAgentStatus} onNavigate={navigate} />}
          <div className="canvas-container" hidden={view !== "canvas"}><Canvas versions={versions} finalVersionId={finalSolution?.versionId} selectingFinal={finalSolution?.saving} onSelectFinal={chooseFinalSolution} onPreviewSolution={openSolutionPreview} solutionAdd={solutionAdd?.runId === activeRunId ? solutionAdd : undefined} onVersionsChanged={refreshVersions} onRenamed={projectFiles.refresh} key={activeRunId ?? "empty"} files={canvasFiles} onSelectVersions={setCanvasVersionIds} run={activeRun} visible={view === "canvas"} addRequest={canvasAdd?.runId === activeRunId ? canvasAdd : undefined} onSelectFile={file => { setCanvasAdd(undefined); setFileSelection(current => ({ runId: activeRunId, items: { ...(current.runId === activeRunId ? current.items : {}), canvas: file.id } })); }} onOpenPreview={path => { setPreviewSolution(undefined); setPreviewEntry(path); setPreviewPanelOpen(false); setView("preview"); }} /></div>
          {view === "preview" && <Showcase key={activeRunId ?? "empty"} run={activeRun} entry={previewEntry}
            version={previewVersion ?? (previewEntry ? undefined : selectedSolution)} finalVersionId={finalSolution?.versionId}
            selectionError={finalSolution?.error} selectingFinal={finalSolution?.saving}
            versionUnavailable={Boolean(finalSolution?.versionId && !selectedSolution && (versionState.error || (!versionState.loading && versionState.runId === activeRunId)))}
            onSelectFinal={chooseFinalSolution} onRetrySelection={() => { refreshFinalSolution(); refreshVersions(); }} />}
          {!conversationView && view !== "canvas" && <DocumentViewer runId={activeRunId} file={documentFile} />}
        </div>

      </section>
      <aside className={`workbench-tools${view === 'canvas' ? ' solution-library-open' : ''}`} id="workbench-tools" hidden={!toolVisible} aria-label={t("Workbench tools")}>
      <div className="conversation-container" hidden={!conversationView}><AgentPanel canSubmit={canSubmitInstruction} onPreviewProject={() => navigate("preview")} canResume={["interrupted", "waiting_for_images"].includes(activeRun?.status ?? "")} connected={Boolean(health?.ok)} disabled={!activeRun || !activeId || loading || creating} timeline={activeRun?.activity ?? timeline} workflow={activeRun ? workflow : []} streamingText={streamingText} running={agentRunning} stopping={stopping} pendingAgentStatus={pendingAgentStatus} clarification={visibleClarification} onSend={(text, images, accepted) => void send(text, images, undefined, accepted)} onStop={() => void stopAgent()} onAnswerClarification={answerClarification} onDismissClarification={() => { if (visibleClarification) setAnsweredClarificationId(visibleClarification.id); setLiveClarification(undefined); }} /></div>
      {view === 'canvas' && <div className="solution-library-switch" role="group" aria-label={t('Editor library')}>
        <button aria-pressed={editorLibrary === 'versions'} onClick={() => setEditorLibrary('versions')}><Layers3 size={16} aria-hidden="true" />{t('Versions')}</button>
        <button aria-pressed={editorLibrary === 'assets'} onClick={() => setEditorLibrary('assets')}><Images size={16} aria-hidden="true" />{t('Assets')}</button>
      </div>}
      {view === 'canvas' && editorLibrary === 'versions' && <SolutionVersions versions={versions} finalVersionId={finalSolution?.versionId} selectingFinal={finalSolution?.saving} selectionError={finalSolution?.error} onSelectFinal={chooseFinalSolution} onPreview={openSolutionPreview}
        loading={Boolean(activeRunId && (versionState.runId !== activeRunId || versionState.loading))} error={Boolean(versionState.runId === activeRunId && versionState.error)}
        onRetry={() => { refreshVersions(); if (!finalSolution?.saving) refreshFinalSolution(); }} onAdd={version => {
          setSolutionAdd({ runId: version.runId, versionId: version.id, nonce: crypto.randomUUID() });
          if (toolPanel.viewportWidth <= 900) setPanelOpen(false);
        }} />}
      {view === 'canvas' && editorLibrary === 'assets' && canvasVersionIds.length > 0 && <div className="solution-library-switch" role="group" aria-label={t('Asset scope')}>
        <button aria-pressed={canvasAssetScope === 'version'} onClick={() => setCanvasAssetScope('version')}>{t('Selected solution')}</button>
        <button aria-pressed={canvasAssetScope === 'project'} onClick={() => setCanvasAssetScope('project')}>{t('Project assets')}</button>
      </div>}
      {view === 'assets' && Boolean(finalSolution?.versionId) && <div className="solution-library-switch" role="group" aria-label={t('Asset scope')}>
        <button aria-pressed={assetScope === 'version'} onClick={() => setAssetScope('version')}>{t('Final solution')}</button>
        <button aria-pressed={assetScope === 'project'} onClick={() => setAssetScope('project')}>{t('Project assets')}</button>
      </div>}
      {!conversationView && (view !== 'canvas' || editorLibrary === 'assets') && <WorkspaceFileList key={`${activeRunId}:${view}`} runId={activeRunId} files={sectionFiles} selected={documentFile?.id} title={view === 'context' ? 'Context' : (view === 'assets' || view === 'canvas') ? 'Asset library' : 'References'} scopeLabel={scopeLabel} emptyLabel={view === 'canvas' && canvasAssetScope === 'version' && canvasVersionIds.length > 1 ? 'Select one solution to view its assets.' : undefined} loading={awaitingFinal || (unavailableFinal && versionState.loading) || projectFiles.loading} error={finalScoped && finalSolution?.error ? finalSolution.error : unavailableFinal && !versionState.loading ? t('Final version unavailable') : projectFiles.error} canvasMode={view === 'canvas'} onAddResult={file => { if (activeRunId) { setCanvasAdd({ runId: activeRunId, fileId: file.id, nonce: crypto.randomUUID() }); if (toolPanel.viewportWidth <= 900) setPanelOpen(false); } }} onSelect={file => { if (view === 'canvas') setFileSelection(current => ({ runId: activeRunId, items: { ...(current.runId === activeRunId ? current.items : {}), canvas: file.id } })); else navigate(view, file); }} onRetry={() => { projectFiles.refresh(); if (finalScoped) { refreshVersions(); refreshFinalSolution(); } }} />}
      <div className="tool-panel-resizer" role="separator" tabIndex={0} aria-label={t("Resize tool panel")} aria-orientation="vertical" aria-controls="workbench-tools" aria-valuemin={toolPanel.minWidth} aria-valuemax={Math.round(toolPanel.maxWidth)} aria-valuenow={Math.round(toolPanel.width)} onPointerDown={toolPanel.onPointerDown} onPointerMove={toolPanel.onPointerMove} onPointerUp={toolPanel.stop} onPointerCancel={toolPanel.stop} onLostPointerCapture={toolPanel.stop} onDoubleClick={toolPanel.reset} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        toolPanel.resize(event.key === "Home" ? toolPanel.minWidth : event.key === "End" ? toolPanel.maxWidth : toolPanel.width + (event.key === "ArrowLeft" ? -20 : 20));
      }} />
      </aside>
      {navigationOpen && <button className="navigation-scrim" aria-label={t("Close project navigation")} onClick={() => setNavigationOpen(false)} />}
      {toolVisible && <button className="agent-scrim" aria-label={t("Close tool panel")} onClick={() => setToolOpen(false)} />}
      {connectionError && !cloudEnabled && <div className="connection-banner"><span><strong>{t("Server unavailable")}</strong><small>{t(connectionError)}</small></span><button onClick={() => void loadWorkspace()} disabled={loading}><RefreshCw className={loading ? "spin" : ""} size={14} /> {loading ? t("Connecting…") : t("Reconnect")}</button></div>}
      {notice && <div className="toast">{t(notice)}</div>}
      {blockingProject && <ProjectBusyDialog operation={blockingProject} title={runs.find(run => run.id === blockingProject.projectId)?.title} onClose={() => setBlockingProject(undefined)} onReturn={() => { const id = blockingProject.projectId; setBlockingProject(undefined); void selectProject(id); }}/>}
      {settingsOpen && runtimeConfig && <SettingsModal initial={runtimeConfig} onClose={() => setSettingsOpen(false)} onSave={saveSettings} />}
    </div></>
  );
}
