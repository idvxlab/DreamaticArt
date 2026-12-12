import { ShieldCheck } from 'lucide-react';
import { useI18n } from '../i18n';

/** Eagerly rendered while the administration bundle is being fetched. */
export function AdminLoading() {
  const { language } = useI18n();
  const chinese = language === 'zh';
  return <section className="admin-loading-screen" aria-busy="true" aria-label={chinese ? '管理后台' : 'Administration'}>
    <div className="admin-loading-content" role="status" aria-live="polite" aria-atomic="true">
      <div className="admin-loading-emblem" aria-hidden="true">
        <span className="admin-loading-ring" />
        <span className="admin-loading-symbol"><ShieldCheck size={23} strokeWidth={1.5} /></span>
      </div>
      <h1>{chinese ? '正在加载管理后台' : 'Loading administration'}</h1>
      <p>{chinese ? '请稍候，管理界面即将就绪。' : 'Please wait while we prepare your administration workspace.'}</p>
    </div>
  </section>;
}
