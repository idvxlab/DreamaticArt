import { PublicationReview } from './PublicationReview';
import { cloudEnabled } from '../cloud-client';
import { cloudRequest } from '../cloud-api';
import type { AccountUser } from '../account/CloudAccountMenu';
import { usePublication, setPublicationPosting } from "../publication-state";
import { useI18n } from "../i18n";
import { LoaderCircle, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { publishProject, type PublishProgress, type PublishCreator } from "../api";

export function PublishDialog({ runId, title, versionId, onClose }: { runId: string; title: string; versionId: string | null; onClose: () => void }) {
  const { t, language } = useI18n();
  const text = (zh: string, en: string) => language === 'zh' ? zh : en;
  const [account, setAccount] = useState<AccountUser>();
  const [accountError, setAccountError] = useState(''), [accountRetry, setAccountRetry] = useState(0);
  useEffect(() => {
    if (!cloudEnabled) return;
    const controller = new AbortController(); setAccount(undefined); setAccountError('');
    void cloudRequest<{user: AccountUser}>('/api/cloud/me', undefined, {signal: controller.signal}).then(data => { if (!controller.signal.aborted) setAccount(data.user); }).catch(error => { if (!controller.signal.aborted) setAccountError(error.message); });
    return () => controller.abort();
  }, [accountRetry]);
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const creatorLoaded = useRef(false);
  const publication = usePublication(runId);
  const status = publication.status;
  const [creator, setCreator] = useState<PublishCreator>(status?.creator ?? { name: "", affiliation: "", website: "" });
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<PublishProgress>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<{ previewUrl?: string; galleryUrl?: string; status?:string;publicState?:string;reason?:string }>();
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { previousFocus?.focus(); };
  }, [runId]);
  useEffect(() => {
    if (status && !creatorLoaded.current) { creatorLoaded.current = true; if (status.creator) setCreator(status.creator); }
    if (!submitting.current) {
      setPublishing(Boolean(status?.inProgress));
      if (publishing && status?.progress?.phase === "completed" && status.receipt) setResult(status.receipt);
      else if (status?.progress?.phase === "failed") setError(status.progress.error);
    }
    if (status?.inProgress) setProgress(status.progress);
  }, [status]);
  useEffect(() => {
    if (!publishing) return;
    const preventLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventLeave);
    return () => window.removeEventListener("beforeunload", preventLeave);
  }, [publishing]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (cloudEnabled && !account) return;
    if (!confirmed || publishing || submitting.current || !status || status.inProgress || ['deleting','delete_failed'].includes(status.review?.publicState ?? '')) return;
    submitting.current = true; setPublishing(true); setError(undefined); setProgress({ phase: "packaging", uploadedBytes: 0, totalBytes: 0 });
    setPublicationPosting(runId, true);
    let continues = false;
    try { setResult(await publishProject(runId, cloudEnabled ? { name: account!.name, affiliation: '', website: account!.website ?? '' } : creator, status.mayExist, versionId, status.review?.publicState==='deleted')); }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setConfirmed(false);
      const value = await publication.refresh(); continues = Boolean(value?.inProgress);
    } finally { submitting.current = false; setPublicationPosting(runId, false); setPublishing(continues); void publication.refresh(); }
  }
  const cleanupBusy = ['deleting','delete_failed'].includes(status?.review?.publicState ?? '');
  const percent = progress?.totalBytes ? Math.min(100, Math.floor(progress.uploadedBytes / progress.totalBytes * 100)) : 0;
  const phase = progress?.phase ?? "packaging";
  const label = phase === "uploading" ? "Uploading project…" : phase === "deploying" ? "Upload complete. Waiting for website deployment…" : phase === "completed" ? "Publication complete" : "Packaging project…";
  return <dialog ref={dialog} className="publish-dialog" aria-labelledby="publish-title" aria-busy={publishing} onCancel={event => { if (publishing) event.preventDefault(); else onClose(); }}>
    <form onSubmit={event => void submit(event)}>
      <header><h2 id="publish-title">{cloudEnabled ? text("提交到作品 Gallery 审核", "Submit to Gallery review") : t("Publish to DreamaticSite")}</h2><button type="button" className="publish-close" aria-label={t("Close publication dialog")} disabled={publishing} onClick={onClose}><X size={16} strokeWidth={1.7} /></button></header>
      {result ? <div role="status"><p>{result.status ? text('已提交，等待管理员审核。批准前不会公开。','Submitted for administrator review. It will remain private until approved.') : `“${title}${t('” has been published.')}`}</p>{result.previewUrl && <a href={result.previewUrl} target="_blank" rel="noreferrer">{t('Open published design')}</a>}{result.galleryUrl && <a href={result.galleryUrl}>{t('View Gallery')}</a>}</div> : <>
        <p><strong>{title}</strong></p><p>{t("Destination:")} {status?.site ?? t("Loading…")}</p>
        {status?.mayExist && <p className="publish-overwrite" role="note">{text('新版本通过审核后才会替换公开版本。提交将替换当前待审候选，旧公开作品在审核期间保持不变。','Updates replace public work only after approval. Submission replaces the pending candidate; approved work remains public during review.')}</p>}
        {status?.review && <PublicationReview review={status.review} projectId={status.receipt?.projectId}/>}
        <p>{text('提交内容包含所选方案、媒体和设计文档。管理员批准前不会公开，会话和系统凭据不会上传。','The selected design, media and documents will be submitted privately. Nothing is public before approval. Sessions and system credentials are excluded.')}</p>
        {cloudEnabled ? <section className="publish-account" aria-label={text('发布账号', 'Publishing account')}>
          <div className="publish-account-heading"><ShieldCheck size={15}/><strong>{text('以当前账号发布', 'Publish with your account')}</strong></div>
          {account ? <><div className="publish-account-profile"><span className="publish-account-avatar" aria-hidden="true">{account.avatarUrl ? <img src={account.avatarUrl} alt="" onError={event => { event.currentTarget.style.display = 'none'; }}/>:null}<span>{account.name.slice(0,1).toUpperCase()}</span></span><div><strong>{account.name}</strong><small>{account.email}</small></div></div>
            {account.website && <p className="publish-account-website">{text('个人网站', 'Personal website')}：{account.website}</p>}
            <p>{text('作品将使用账号昵称和个人网站署名；邮箱及登录凭据不会公开。请在右上角个人资料中修改署名信息。', 'Your display name and personal website will appear with the work. Your email and sign-in credentials stay private. Update your details from the profile menu.')}</p></>
            : accountError ? <><p role="alert">{accountError}</p><button type="button" onClick={()=>setAccountRetry(value=>value+1)}>{t('Retry')}</button></> : <p role="status"><LoaderCircle size={14} className="spin"/>{text('正在读取账号信息…', 'Loading your account…')}</p>}
        </section> : <>
        <fieldset disabled={publishing}><legend>{t("Creator · optional")}</legend>
          <label>{t("Name")}<input autoComplete="name" maxLength={80} value={creator.name} onChange={event => setCreator({ ...creator, name: event.target.value })} /></label>
          <label>{t("Organization")}<input autoComplete="organization" maxLength={160} value={creator.affiliation} onChange={event => setCreator({ ...creator, affiliation: event.target.value })} /></label>
          <label>{t("Website")}<input type="url" placeholder="https://" maxLength={500} value={creator.website} onChange={event => setCreator({ ...creator, website: event.target.value })} /></label>
        </fieldset>
        <p>{t("Leave the name blank to publish as Anonymous. Creator details are self-declared and do not sign you in.")}</p>
        </>}
        <label className="publish-consent"><input type="checkbox" disabled={publishing || !status || (cloudEnabled && !account)} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{text(status?.review?.publicState==='deleted' ? '我确认以新的发布身份提交审核，并有权公开分享这些内容。' : '我确认提交审核，并有权在批准后公开分享这些内容。', status?.review?.publicState==='deleted' ? 'I confirm a new publication identity for review and have the right to share this content.' : 'I confirm submission for review and have the right to share this content after approval.')}</label>
      </>}
      {publishing && <section className="publish-progress" role="status" aria-live="polite"><span><LoaderCircle size={15} className="spin" />{t(label)}{phase === "uploading" ? ` ${percent}%` : ""}</span><progress aria-label={t("Publication progress")} max={100} value={phase === "packaging" ? undefined : percent} /><small>{t("Please wait. Keep this window open until publication finishes.")}</small></section>}
      {(error || publication.error) && <p role="alert">{t(error || publication.error!)}</p>}
      {!status && publication.error && <button type="button" onClick={() => void publication.refresh()}>{t("Retry")}</button>}
      <footer><button type="button" disabled={publishing} onClick={onClose}>{result ? t("Done") : t("Cancel")}</button>{!result && <button type="submit" className="primary" disabled={!confirmed || publishing || !status || cleanupBusy || (cloudEnabled && !account)}>{publishing ? t("Publishing…") : text(status?.mayExist ? '提交更新审核' : '提交审核',status?.mayExist ? 'Submit update for review' : 'Submit for review')}</button>}</footer>
    </form>
  </dialog>;
}
