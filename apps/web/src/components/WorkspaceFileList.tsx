import { useEffect, useRef, useState } from 'react';
import { uploadCanvasMedia } from '../api';
import { ExternalLink, RefreshCw, Upload } from 'lucide-react';
import { useI18n } from '../i18n';
import { CANVAS_MEDIA_MIME, mediaKind } from '../canvas-media';
import { MediaRename } from './MediaRename';
import { FileListPreview } from './FileListPreview';
import type { ProjectFile } from '../types';
export function WorkspaceFileList({ runId, files, selected, title, scopeLabel, emptyLabel, loading, error, onSelect, onRetry, canvasMode = false, onRenamed, onAddResult }: { runId?: string; files: ProjectFile[]; selected?: string; title: string; scopeLabel?: string; emptyLabel?: string; loading: boolean; error?: string; onSelect: (file: ProjectFile) => void; onRetry: () => void; canvasMode?: boolean; onRenamed?: () => void; onAddResult?: (file: ProjectFile) => void }) {
  const { t } = useI18n();
  const shownFiles = canvasMode ? files.filter(file => mediaKind(file)) : files;
  const groups = [...new Set(shownFiles.map(file => file.group))];
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const [uploading, setUploading] = useState(false);
  const uploadController = useRef<AbortController | undefined>(undefined);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadLock = useRef(false);
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string>();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; uploadController.current?.abort(); }; }, []);
  useEffect(() => {
    if (!uploading || !window.dreamaticCloudDesktop) return;
    const warn = (event: BeforeUnloadEvent) => {event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return () => window.removeEventListener('beforeunload',warn);
  }, [uploading]);
  async function upload(selected: FileList | null) {
    if (!selected?.length || !runId || uploadLock.current) return;
    const batch = [...selected];
    if (input.current) input.current.value = '';
    const invalid = batch.some(file => !/\.(png|jpe?g|webp|gif|svg|mp4|webm|mov)$/iu.test(file.name));
    if (invalid) { setUploadMessage('Only image and video files can be uploaded to Canvas.'); return; }
    if (batch.some(file => file.size > 100 * 1024 * 1024)) { setUploadMessage('Each media file must be 100 MB or smaller.'); return; }
    uploadLock.current = true;
    setUploading(true); setUploadMessage(undefined);
    const controller = new AbortController(); uploadController.current = controller; setUploadProgress(0);
    try {
      for (let index = 0; index < batch.length; index++) {
        if (controller.signal.aborted) break;
        await uploadCanvasMedia(runId, batch[index]!, window.dreamaticCloudDesktop ? { signal: controller.signal, onProgress: fraction => { if (mounted.current) setUploadProgress(Math.round(100 * (index + fraction) / batch.length)); } } : undefined);
      }
    } catch (error) { if (mounted.current) setUploadMessage(error instanceof Error ? error.message : 'Media upload failed. Please try again.'); }
    finally { uploadLock.current = false; if (mounted.current) { setUploading(false); onRetry(); } }
  }
  return <section className={`workspace-files${canvasMode ? ' editor-asset-list' : ''}`}><header className={canvasMode ? 'agent-header library-heading' : 'agent-header'}><strong>{t(title)}{canvasMode && <span>{shownFiles.length}</span>}</strong><button className={canvasMode ? "file-refresh library-icon-button" : "file-refresh"} onClick={onRetry} aria-label={t('Refresh files')}><RefreshCw size={14} /></button></header>
    {scopeLabel && <p className="workspace-file-scope">{scopeLabel}</p>}
    {canvasMode && <div className="canvas-upload-area">
      <input ref={input} type="file" hidden multiple accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.mp4,.webm,.mov" aria-label={t('Upload media files')} onChange={event => void upload(event.target.files)} />
      <button type="button" className={`canvas-upload-zone${dragOverUpload ? ' drag-over' : ''}`} aria-label={t('Upload media')} aria-disabled={!runId || uploading} aria-busy={uploading} onClick={() => { if (runId && !uploadLock.current) input.current?.click(); }}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault(); event.stopPropagation();
          event.dataTransfer.dropEffect = runId && !uploadLock.current ? 'copy' : 'none';
          if (runId && !uploadLock.current) setDragOverUpload(true);
        }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOverUpload(false); }}
        onDrop={event => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault(); event.stopPropagation(); setDragOverUpload(false);
          void upload(event.dataTransfer.files);
        }}>
        {uploading ? <RefreshCw size={22} className="spin" /> : <Upload size={22} strokeWidth={1.6} />}
        <span className="editor-upload-copy"><strong>{t(uploading ? 'Uploading…' : dragOverUpload ? 'Drop files to upload' : 'Upload media')}</strong>
          <small>{t('Drop images or videos here, up to 100 MB each.')}</small>
        </span>
      </button>
      {uploadMessage && <p className="canvas-upload-feedback" role="alert">{t(uploadMessage)}</p>}
      {uploading && <span className="canvas-upload-feedback" role="status">{t('Uploading…')}{window.dreamaticCloudDesktop && <><progress aria-label="Upload progress / 上传进度" max={100} value={uploadProgress}/><span>{uploadProgress}%</span><button type="button" onClick={()=>uploadController.current?.abort()}>{document.documentElement.lang.startsWith('zh') ? '取消上传' : 'Cancel upload'}</button></>}</span>}
    </div>}
    <div className="workspace-file-scroll">
    {loading && <p role="status">{t('Loading files…')}</p>}
    {error && <p role="alert">{t('Could not load project files')}<small>{error}</small><button onClick={onRetry}>{t('Retry')}</button></p>}
    {!loading && !error && !shownFiles.length && <p>{t(emptyLabel ?? 'No files in this section yet')}</p>}
    {groups.map(group => <section className="workspace-file-group" key={group}><h3>{t(group)}</h3>{shownFiles.filter(file => file.group === group).map(file => {
      const draggable = Boolean(canvasMode && runId && mediaKind(file));
      return <div className="workspace-file-row" key={file.id}><button className={`workspace-file-item${selected === file.id ? ' selected' : ''}${draggable ? ' draggable-media' : ''}`} draggable={draggable} onDragStart={event => {
        if (!draggable || !runId) { event.preventDefault(); return; }
        event.dataTransfer.setData(CANVAS_MEDIA_MIME, JSON.stringify({ runId, fileId: file.id }));
        event.dataTransfer.effectAllowed = 'copy';
      }} aria-pressed={selected === file.id} onClick={() => onSelect(file)}><FileListPreview file={file} runId={runId} /><span className="workspace-file-label"><strong>{file.category === 'context' && file.versionId ? t(file.title) : file.title}</strong><small title={canvasMode ? file.path : undefined}>{canvasMode ? file.kind.toUpperCase() : file.path ?? file.url ?? file.kind.toUpperCase()}</small></span>{file.url && <ExternalLink size={12} />}</button>{draggable && runId && !file.versionId && <MediaRename runId={runId} file={file} onRenamed={onRenamed ?? onRetry} onAddResult={onAddResult} />}</div>;
    })}</section>)}
  </div></section>;
}
