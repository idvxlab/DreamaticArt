import { useEffect, useRef } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { BlockingOperation } from '../cloud-client';

export function ProjectBusyDialog({operation,title,onClose,onReturn}:{operation:BlockingOperation;title?:string|undefined;onClose:()=>void;onReturn:()=>void}) {
  const {language}=useI18n(), text=(zh:string,en:string)=>language==='zh'?zh:en;
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const previous=document.activeElement as HTMLElement|null;dialog.current?.showModal();return()=>previous?.focus();},[]);
  const message=operation.state==='waiting'
    ? text('该项目正在等待你补充需求。请先返回并完成或取消原流程。','This project is waiting for your answers. Return to complete or cancel its workflow.')
    : operation.state==='review'
    ? text('该项目的远端结果待核查。请返回项目查看状态，必要时联系管理员。','This project requires result verification. Return to check its status or contact an administrator.')
    : text('该项目仍在排队、生成或取消处理中。请等待结束，或返回项目查看进度。','This project is queued, generating, or awaiting cancellation confirmation. Wait for it to finish or return to view progress.');
  return <dialog ref={dialog} className="admin-action-dialog cloud-quota-dialog" aria-labelledby="project-busy-title" aria-describedby="project-busy-description" onCancel={event=>{event.preventDefault();onClose();}}>
    <header><div className="settings-icon"><CircleHelp size={18}/></div><h2 id="project-busy-title">{text('当前还有项目尚未结束','A project is still in progress')}</h2><button type="button" aria-label={text('关闭','Close')} onClick={onClose}><X size={17}/></button></header>
    <div className="admin-action-body"><strong>{title||text('当前项目','Current project')}</strong><p id="project-busy-description">{message}</p><p className="cloud-quota-note">{text('同一账号同时只能执行一个生成流程。已有作品仍可查看；本次操作未执行，也未扣除额度。','Each account can run one generation workflow at a time. Existing work remains available. This operation was not executed and no allowance was charged.')}</p></div>
    <footer><button type="button" className="admin-button" onClick={onClose} autoFocus>{text('暂不新建','Not now')}</button><button type="button" className="admin-button primary" onClick={onReturn}>{text('返回该项目','Return to project')}</button></footer>
  </dialog>;
}
