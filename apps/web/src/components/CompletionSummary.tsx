import type { CompletionSummary as Summary } from '@dreamatic/project-data';
import { useI18n } from '../i18n';
import { assetUrl } from '../asset-url';

export function CompletionSummary({ summary, showHeading = true }: { summary: Summary | import('@dreamatic/project-data').NativeRunSummary; showHeading?: boolean }) {
  const { t, language } = useI18n();
  const count = (value: number) => value.toLocaleString(language === 'zh' ? 'zh-CN' : 'en-US');
  const duration = (ms: number) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    return [h ? `${h}${t('hr')}` : '', m ? `${m}${t('min')}` : '', `${s}${t('sec')}`].filter(Boolean).join(' ');
  };
  if ('engine' in summary) return <section className="completion-summary" aria-label={t('Run summary')}>
    {showHeading && <strong>{summary.outcome === 'delivered' ? t('Design task completed') : t('Run summary')}</strong>}
    <p>{t('Status')}: {t(summary.outcome)}</p>
    <p>Researcher: {count(summary.modelCalls.researcher)} · Designer: {count(summary.modelCalls.designer)}</p>
    <p>{t('Model tokens')}: {summary.reportedTokens === null ? t('Unknown') : count(summary.reportedTokens)}{summary.unreportedModelCalls > 0 && summary.reportedTokens !== null ? '+' : ''}</p>
    <p>{t('Time')}: {summary.durationMs === null ? t('Unknown') : duration(summary.durationMs)}</p>
    {summary.timingIncomplete && <small className="completion-note">{t('Some timing records are incomplete; only observed execution time is counted.')}</small>}
    {summary.unreportedModelCalls > 0 && <small className="completion-note">{t('+ indicates reported tokens only; unreported usage is excluded.')}</small>}
    {summary.mediaUsage && <p>{t('Media usage')}: Token {summary.mediaUsage.reportedTokens === null ? t('Unknown') : count(summary.mediaUsage.reportedTokens)}{summary.mediaUsage.reportedTokens !== null && (summary.mediaUsage.unreportedAttempts > 0 || summary.mediaUsage.legacyAttempts > 0) ? '+' : ''} · {t('Execution attempts')}: {count(summary.mediaUsage.executions)} · {t('Reconciliation attempts')}: {count(summary.mediaUsage.reconciliations)}</p>}
    {summary.mediaUsage && (summary.mediaUsage.unreportedAttempts > 0 || summary.mediaUsage.legacyAttempts > 0) && <small className="completion-note">{t('Media usage is incomplete.')}</small>}
    {!summary.mediaUsage && summary.imageCalls > 0 && <small className="completion-note">{t('Image usage is not collected.')}</small>}
    <ul>{summary.deliverables.map(item => <li key={item.path}><a href={assetUrl(item.path)} target="_blank" rel="noreferrer">{item.label}</a></li>)}</ul>
  </section>;
  const images = summary.deliverables.filter(item => item.kind === 'image');
  const videos = summary.deliverables.filter(item => item.kind === 'video');
  const pages = summary.deliverables.filter(item => item.kind === 'page');
  const documents = summary.deliverables.filter(item => item.kind === 'document');
  const stages: Record<string, string> = { orchestrator: 'Intent understanding', researcher: 'Research', designer: 'Design', builder: 'Image generation and showcase' };
  return <section className="completion-summary" aria-label={t('Project completion summary')}>
    {showHeading && <strong>{t('Design task completed')}</strong>}
    <p className="completion-products">{t('Deliverables')}: {count(images.length)} {t(images.length === 1 ? 'design image' : 'design images')}, {videos.length ? `${count(videos.length)} ${t(videos.length === 1 ? 'Video' : 'Videos')}, ` : ''}{count(pages.length)} {t(pages.length === 1 ? 'showcase page' : 'showcase pages')}, {count(documents.length)} {t(documents.length === 1 ? 'design document' : 'design documents')}.</p>
    {images.length > 0 && <details className="completion-products-list"><summary>{t('Design images')}</summary><ul>{images.map(item => <li key={item.path}><a href={assetUrl(item.path)} target="_blank" rel="noreferrer">{item.label}</a></li>)}</ul></details>}
    {videos.length > 0 && <details className="completion-products-list"><summary>{t('Videos')}</summary><ul>{videos.map(item => <li key={item.path}><a href={assetUrl(item.path)} target="_blank" rel="noreferrer">{item.label}</a></li>)}</ul></details>}
    {documents.length > 0 && <p className="completion-documents">{documents.map((item, i) => <span key={item.path}>{i > 0 ? ' · ' : ''}<a href={assetUrl(item.path)} target="_blank" rel="noreferrer">{t(item.label)}</a></span>)}</p>}
    <p>{t('Total elapsed time')}: {duration(summary.elapsedMs)}</p>
    <p>{t('Execution')}: {duration(summary.executionMs)}{summary.pausedMs > 1000 ? ` · ${t('Waiting / paused')}: ${duration(summary.pausedMs)}` : ''}</p>
    <table aria-label={t('Stage time and tokens')}>
      <thead><tr><th>{t('Stage')}</th><th>{t('Time')}</th><th>Token</th></tr></thead>
      <tbody>{summary.stages.map(stage => <tr key={stage.stage}><td>{t(stages[stage.stage] || stage.stage)}{stage.attempts === 0 && stage.tokens === 0 && stage.unreportedCalls === 0 ? ` · ${t('Reused')}` : ''}</td><td>{duration(stage.durationMs)}</td><td>{count(stage.tokens)}{stage.unreportedCalls > 0 ? '+' : ''}</td></tr>)}</tbody>
      <tfoot><tr><th>{t('Total')}</th><td>{duration(summary.executionMs)}</td><td>{count(summary.tokens)}{summary.unreportedCalls > 0 ? '+' : ''}</td></tr></tfoot>
    </table>
    <small className="completion-note">{t('Stage time includes tools and retries. Tokens include reported cache and reasoning usage.')}</small>
    {summary.timingIncomplete && <small className="completion-note">{t('Some timing records are incomplete; only observed execution time is counted.')}</small>}
    {summary.unreportedImageCalls > 0 && <small className="completion-note">{t('Image token usage was not reported by the provider.')}</small>}
    {summary.unreportedCalls > 0 && <small className="completion-note">{t('+ indicates reported tokens only; unreported usage is excluded.')}</small>}
  </section>;
}
