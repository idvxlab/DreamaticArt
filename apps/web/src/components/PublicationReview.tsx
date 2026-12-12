import { ChevronDown, Clock3, ExternalLink, MessageSquare, ShieldCheck } from 'lucide-react';
import type { PublicationStatus } from '../api';
import { useI18n } from '../i18n';

type Review = NonNullable<PublicationStatus['review']>;
const labels: Record<string, [string, string]> = {
  pending: ['待审核', 'Pending review'], approved: ['已批准', 'Approved'],
  returned: ['已退回', 'Returned'], blocked: ['已屏蔽', 'Blocked'],
  deleted: ['已删除', 'Deleted'], deleting: ['文件清理中', 'Removing files'],
  delete_failed: ['清理未完成', 'Removal incomplete'], superseded: ['已替换', 'Superseded'],
  published: ['已公开', 'Published'], unpublished: ['未公开', 'Unpublished'],
  unregistered: ['待核查', 'Needs review'],
};

export function PublicationReview({ review, projectId }: { review: Review; projectId?: string }) {
  const { language } = useI18n();
  const zh = language === 'zh';
  const text = (chinese: string, english: string) => zh ? chinese : english;
  const label = (state?: string) => labels[state ?? '']?.[zh ? 0 : 1] ?? state ?? '—';
  const publicState = review.publicState;
  const cleanup = publicState === 'deleting' || publicState === 'delete_failed';
  const primary = publicState && ['blocked', 'deleted', 'deleting', 'delete_failed'].includes(publicState) ? publicState : review.status;
  const history = review.submissions ?? [];
  const message = cleanup
    ? publicState === 'delete_failed'
      ? text('官网文件清理尚未完成，请联系管理员重试。完成前暂不能重新提交。', 'Hosted file removal is incomplete. Contact an administrator to retry before resubmitting.')
      : review.cleanupTarget === 'returned'
        ? text('正在清理官网发布文件。完成后，你可以修改原项目并重新提交审核。', 'Hosted publication files are being removed. Once complete, revise your original project and resubmit for review.')
        : text('正在清理官网发布文件，完成前暂不能重新提交。', 'Hosted publication files are being removed. Resubmission is unavailable until completion.')
    : publicState === 'returned'
      ? text('官网发布文件已清理，Art 原项目保留。修改后可重新提交审核。', 'Hosted publication files have been removed. Your original Art project is retained and can be revised for resubmission.')
      : publicState === 'deleted'
        ? text('原发布已物理删除。再次提交将创建新的发布身份，并重新审核。', 'The old publication was permanently removed. Resubmitting creates a new publication identity for review.')
        : primary === 'returned'
          ? text('请根据审核意见修改后，重新提交此版本。', 'Revise this version according to the review feedback, then resubmit.')
          : primary === 'pending'
            ? text(publicState === 'published' ? '新版本正在审核，当前已批准版本继续公开。' : '提交已收到，管理员批准后才会公开。', publicState === 'published' ? 'Your update is under review. The approved version remains public.' : 'Your submission is under review and will become public only after approval.')
            : undefined;
  const formatDate = (value: string) => Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-GB', { year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date(value))
    : text('时间未知', 'Date unavailable');

  return <section className="publication-review" aria-label={text('发布审核', 'Publication review')}>
    <div className="publication-review-heading">
      <span className="publication-review-icon" aria-hidden="true"><ShieldCheck size={17} strokeWidth={1.6}/></span>
      <h3>{text('审核状态', 'Review status')}</h3>
      <span className="publication-review-badge" data-state={primary} role="status"><span aria-hidden="true"/>{label(primary)}</span>
    </div>
    {review.reason && <div className="publication-review-feedback"><span><MessageSquare size={13} aria-hidden="true"/>{text('审核意见', 'Review feedback')}</span><p>{review.reason}</p></div>}
    {message && <p className="publication-review-explanation">{message}</p>}
    {publicState && !['published','unpublished'].includes(publicState) && publicState !== primary && <p className="publication-review-explanation">{text('公开状态', 'Public state')}：{label(publicState)}</p>}
    <details className="publication-review-history">
      <summary><Clock3 size={14} aria-hidden="true"/><span>{text('提交历史', 'Submission history')}</span><span className="publication-review-count">{history.length}</span><ChevronDown className="publication-review-chevron" size={15} aria-hidden="true"/></summary>
      <div className="publication-review-timeline" role="region" aria-label={text('提交记录', 'Submission records')} tabIndex={0}>
        {history.length ? <ol>{history.map(item=><li key={item.id}>
          <div className="publication-review-event"><time dateTime={item.created}>{formatDate(item.created)}</time><span className="publication-review-event-state">{label(item.state)}</span></div>
          {item.reason && <p>{item.reason}</p>}
          {projectId && item.entry && <a className="publication-review-preview" href={`/api/gallery/submissions/${encodeURIComponent(projectId)}/submissions/${encodeURIComponent(item.id)}/files/${item.entry.split('/').map(encodeURIComponent).join('/')}`} target="_blank" rel="noopener noreferrer">{text('私有预览', 'Private preview')}<ExternalLink size={12} aria-hidden="true"/></a>}
        </li>)}</ol> : <p className="publication-review-empty">{text('暂无提交记录', 'No submission history yet')}</p>}
      </div>
    </details>
  </section>;
}
