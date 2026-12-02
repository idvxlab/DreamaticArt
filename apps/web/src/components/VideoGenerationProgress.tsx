import type { VideoProgress } from '@dreamatic/project-data/workflow-progress';
import { useI18n } from '../i18n';

const labels = {
  queued: 'Queued', submitting: 'Submitting video', running: 'Generating video',
  downloading: 'Downloading video', saved: 'Saved', failed: 'Failed',
  cancelled: 'Cancelled', interrupted: 'Interrupted', unknown: 'Waiting for video status',
} as const;

export function VideoGenerationProgress({ batch, now }: { batch: VideoProgress; now: number }) {
  const { t } = useI18n();
  const saved = Object.values(batch.items).filter(item => item.state === 'saved').length;
  return <div className="image-waiting-status" role="region" aria-label={t('Video generation progress')}>
    <p className="image-waiting-note">{t('Video generation can take several minutes. Keep Dreamatic · Art running until the task finishes.')}</p>
    <div className="image-progress-label"><strong>{t('Videos saved')}: {saved} / {batch.total}</strong></div>
    <progress aria-label={t('Videos saved')} value={saved} max={batch.total} />
    <ul className="video-progress-list">{Object.entries(batch.items).map(([id, item]) => {
      const active = ['submitting', 'running', 'downloading', 'unknown'].includes(item.state);
      const percent = item.state === 'saved' ? 100 : item.state === 'running' ? item.progress : undefined;
      const seconds = item.durationMs !== undefined ? Math.round(item.durationMs / 1000) : item.startedAt ? Math.max(0, Math.floor((now - Date.parse(item.startedAt)) / 1000)) : undefined;
      return <li key={id}>
        <div className="image-progress-label"><span>{item.label || id}</span><small role="status">{t(labels[item.state])}{percent !== undefined ? ` · ${percent}%` : ''}{seconds !== undefined ? ` · ${seconds}${t('sec')}` : ''}</small></div>
        {(active || item.state === 'saved') && <progress aria-label={`${item.label || id} ${t('Video generation progress')}`} value={percent} max={100} />}
      </li>;
    })}</ul>
  </div>;
}
