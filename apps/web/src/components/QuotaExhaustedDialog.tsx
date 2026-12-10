import { useEffect, useRef } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useI18n } from '../i18n';

export function QuotaExhaustedDialog({ onClose }: { onClose: () => void }) {
  const { language } = useI18n(), text = (zh: string, en: string) => language === 'zh' ? zh : en;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; dialog.current?.showModal(); return () => previous?.focus(); }, []);
  return <dialog ref={dialog} className="admin-action-dialog cloud-quota-dialog" aria-labelledby="quota-exhausted-title" aria-describedby="quota-exhausted-description" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><div className="settings-icon"><CircleHelp size={18}/></div><h2 id="quota-exhausted-title">{text('可用额度不足', 'Insufficient allowance')}</h2><button type="button" aria-label={text('关闭', 'Close')} onClick={onClose}><X size={17}/></button></header>
    <div className="admin-action-body"><p id="quota-exhausted-description">{text('当前可用生成次数为 0，暂时无法新增项目或提交新的生成指令。请联系管理员增加额度后重试。', 'You have no available generation uses. Creating projects and submitting new generation instructions is unavailable. Contact an administrator to add allowance.')}</p><p className="cloud-quota-note">{text('已有作品仍可查看。已预占额度的任务可继续完成。', 'You can still view existing work and complete tasks with a reserved use.')}</p></div>
    <footer><button type="button" autoFocus className="admin-button primary" onClick={onClose}>{text('知道了', 'Got it')}</button></footer>
  </dialog>;
}
