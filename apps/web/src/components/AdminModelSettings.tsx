import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, CircleCheck, KeyRound, LoaderCircle, LockKeyhole, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Trash2, Wifi } from 'lucide-react';
import { imageEndpoints, imageEndpointUpdates } from '@dreamatic/project-data/image-endpoints';
import type { ConfigField, RuntimeConfig } from '../api';
import { cloudRequest } from '../cloud-api';
import { useI18n } from '../i18n';

// Keep the same basic/advanced boundary as dev's Settings dialog.
const BASIC_KEYS: Record<string, string[]> = {
  reasoning: ['DREAMATIC_PROVIDER_TYPE', 'DREAMATIC_BASE_URL', 'DREAMATIC_API_KEY', 'DREAMATIC_MODEL'],
  image: ['DREAMATIC_IMAGE_BASE_URL', 'DREAMATIC_IMAGE_API_KEY', 'DREAMATIC_IMAGE_MODEL', 'DREAMATIC_IMAGE_DEFAULT_SIZE', 'DREAMATIC_IMAGE_SAVE_FORMAT', 'DREAMATIC_IMAGE_JPEG_QUALITY', 'DREAMATIC_IMAGE_EDIT_ENABLED', 'DREAMATIC_IMAGE_EDIT_MODEL'],
  video: ['DREAMATIC_VIDEO_ENABLED', 'DREAMATIC_VIDEO_PROVIDER', 'DREAMATIC_VIDEO_BASE_URL', 'DREAMATIC_VIDEO_API_KEY', 'DREAMATIC_VIDEO_MODEL', 'DREAMATIC_VIDEO_DEFAULT_DURATION', 'DREAMATIC_VIDEO_DEFAULT_RATIO', 'DREAMATIC_VIDEO_DEFAULT_RESOLUTION'],
  system: ['DREAMATIC_MODEL_TURN_TIMEOUT_MS', 'DREAMATIC_MODEL_GENERATION_TIMEOUT_MS', 'DREAMATIC_IMAGE_TIMEOUT_MS', 'DREAMATIC_IMAGE_CONCURRENCY'],
};
const MODULE_ORDER = ['reasoning', 'image', 'video', 'search', 'system'];
const MODULE_LABELS: Record<string, [string, string]> = {
  reasoning: ['推理模型', 'Reasoning'], image: ['图像模型', 'Image'], video: ['视频模型', 'Video'],
  search: ['搜索服务', 'Search'], system: ['运行参数', 'Runtime'],
};
type ConnectionResult = { status: string; httpStatus?: number; durationMs: number };

export function AdminModelSettings({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { language, t } = useI18n();
  const text = (zh: string, en: string) => language === 'zh' ? zh : en;
  const id = useId();
  const [saved, setSaved] = useState<RuntimeConfig>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [clearSecrets, setClearSecrets] = useState<string[]>([]);
  const [module, setModule] = useState('reasoning');
  const [saving, setSaving] = useState(false), [testing, setTesting] = useState(false);
  const [error, setError] = useState(''), [savedNotice, setSavedNotice] = useState(false);
  const [connection, setConnection] = useState<ConnectionResult>();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void cloudRequest<RuntimeConfig>('/api/config', undefined, { signal: controller.signal }).then(data => {
      setSaved(data); setValues(data.values); setSecrets({}); setClearSecrets([]); setError('');
      const available = data.modules.filter(item => data.fields.some(field => field.module === item.id));
      setModule(current => available.some(item => item.id === current) ? current : available[0]?.id ?? 'reasoning');
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [reload]);

  const changes = useMemo(() => Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== saved?.values[key])), [values, saved]);
  const pendingCount = Object.keys(changes).length + Object.values(secrets).filter(Boolean).length + clearSecrets.length;
  const dirty = pendingCount > 0;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);

  const modules = saved?.modules.filter(item => saved.fields.some(field => field.module === item.id)).sort((a, b) => {
    const rank = (value: string) => MODULE_ORDER.includes(value) ? MODULE_ORDER.indexOf(value) : MODULE_ORDER.length;
    return rank(a.id) - rank(b.id);
  }) ?? [];
  const active = modules.find(item => item.id === module);
  const fields = saved?.fields.filter(field => field.module === module) ?? [];
  const basic = fields.filter(field => !BASIC_KEYS[module] || BASIC_KEYS[module].includes(field.key)).sort((a, b) => BASIC_KEYS[module] ? BASIC_KEYS[module].indexOf(a.key) - BASIC_KEYS[module].indexOf(b.key) : 0);
  const advanced = fields.filter(field => BASIC_KEYS[module] && !BASIC_KEYS[module].includes(field.key));
  const locked = saving || testing;
  const endpoints = imageEndpoints(values);
  const labelForModule = (moduleId: string, fallback: string) => MODULE_LABELS[moduleId]?.[language === 'zh' ? 0 : 1] ?? t(fallback);

  function changed() { setSavedNotice(false); setConnection(undefined); setError(''); }
  function update(field: ConfigField, value: string) {
    changed();
    if (field.type === 'secret') {
      setSecrets(current => ({ ...current, [field.key]: value }));
      return;
    }
    setValues(current => ({ ...current, ...imageEndpointUpdates(current, { [field.key]: value }) }));
  }
  function reset() {
    if (!saved) return;
    setValues(saved.values); setSecrets({}); setClearSecrets([]); changed();
  }
  async function save() {
    setSaving(true); setError(''); setConnection(undefined);
    try {
      const next = await cloudRequest<RuntimeConfig>('/api/config', { values: changes, secrets, clearSecrets }, { method: 'PUT' });
      setSaved(next); setValues(next.values); setSecrets({}); setClearSecrets([]); setSavedNotice(true);
    } catch (reason) { setError((reason as Error).message); }
    finally { setSaving(false); }
  }
  async function testConnection() {
    setTesting(true); setError(''); setConnection(undefined); setSavedNotice(false);
    try { setConnection(await cloudRequest<ConnectionResult>('/api/admin/config/test', { service: module })); }
    catch (reason) { setError((reason as Error).message); }
    finally { setTesting(false); }
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? modules.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + modules.length) % modules.length;
    const target = modules[next];
    if (target) { setModule(target.id); setConnection(undefined); document.getElementById(`${id}-tab-${target.id}`)?.focus(); }
  }
  function renderField(field: ConfigField, isAdvanced = false) {
    const secret = field.type === 'secret', clearing = clearSecrets.includes(field.key);
    const value = (secret ? secrets[field.key] : values[field.key]) ?? '';
    const json = !secret && /JSON|CAPABILITIES/.test(field.label + field.key);
    const label = t(field.label), fieldId = `${id}-field-${field.key}`;
    return <div className={`admin-config-field${json ? ' admin-config-field--wide' : ''}`} key={field.key}>
      <label htmlFor={fieldId}>
        <span className="admin-field-label">{label}{secret && <em className={`admin-key-state${clearing ? ' is-clearing' : ''}`}>
          {clearing ? text('保存后清除', 'Clears on save') : saved?.secretConfigured[field.key] ? <><Check size={11}/>{text('已配置', 'Configured')}</> : text('未单独配置', 'Not configured separately')}
        </em>}</span>
        {isAdvanced && <code className="config-env-key">{field.key}</code>}
      </label>
      {secret ? <div className="admin-secret-input">
        <KeyRound size={14} aria-hidden="true"/>
        <input id={fieldId} aria-label={label} type="password" value={value} autoComplete="new-password" disabled={locked || clearing}
          placeholder={clearing ? text('保存后将移除此密钥', 'This key will be removed on save') : t('Leave blank to keep the current key')}
          onChange={event => update(field, event.target.value)}/>
        <button type="button" className={clearing ? 'is-clearing' : ''} aria-pressed={clearing}
          aria-label={clearing ? text(`撤销清除${label}`, `Undo clearing ${label}`) : text(`清除${label}`, `Clear ${label}`)}
          title={clearing ? text('撤销清除', 'Undo clearing') : text('保存时清除此密钥', 'Clear this key when saving')}
          disabled={locked || (!clearing && !saved?.secretConfigured[field.key])}
          onClick={() => { changed(); setClearSecrets(current => clearing ? current.filter(key => key !== field.key) : [...current, field.key]); setSecrets(current => ({ ...current, [field.key]: '' })); }}>
          {clearing ? <RotateCcw size={14}/> : <Trash2 size={14}/>}
        </button>
      </div> : field.options ? <select id={fieldId} aria-label={label} value={value} disabled={locked} onChange={event => update(field, event.target.value)}>
        {(field.options.includes(value) ? field.options : [value, ...field.options]).map(option => <option key={option} value={option}>{t(option) || t('Automatic / default')}</option>)}
      </select> : json ? <textarea id={fieldId} aria-label={label} rows={4} value={value} spellCheck={false} disabled={locked} placeholder={field.example} onChange={event => update(field, event.target.value)}/>
        : <input id={fieldId} aria-label={label} type={field.type === 'number' ? 'number' : field.type === 'url' ? 'url' : 'text'} value={value} disabled={locked} min={field.min} max={field.max}
          step={field.type === 'number' ? 1 : undefined} placeholder={field.example} autoComplete="off" onChange={event => update(field, event.target.value)}/>}
      {field.description && <small className="config-help" id={`${fieldId}-help`}>{t(field.description)}</small>}
    </div>;
  }

  const connectionLabels: Record<string, string> = {
    reachable: text('连接正常', 'Connection available'), unsupported: text('此服务不支持模型目录检测', 'Model directory checks are not supported'),
    rejected: text('服务拒绝了连接请求', 'The service rejected the connection'), unavailable: text('暂时无法连接服务', 'The service is unavailable'),
  };
  return <section className="admin-settings settings-modal config-modal" aria-label={text('模型服务设置', 'Model service settings')}>
    <header>
      <div className="settings-icon"><SlidersHorizontal size={17}/></div>
      <span><strong>{text('模型与服务', 'Models & services')}</strong><small>{text('统一配置云端服务，对所有用户生效。', 'Shared cloud configuration for everyone in your workspace.')}</small></span>
      <span className="admin-access-badge"><ShieldCheck size={13}/>{text('管理员', 'Administrator')}</span>
    </header>
    <div className="admin-settings-note"><LockKeyhole size={14}/><span>{text('密钥仅存于服务端，留空保留当前值。', 'Keys stay on the server. Leave a key blank to keep its current value.')}</span></div>
    {!saved ? <div className="admin-loading" role="status">{error ? <><span>{error}</span><button type="button" onClick={() => { setError(''); setReload(current => current + 1); }}>{text('重新加载', 'Try again')}</button></> : <><LoaderCircle size={18} className="admin-spin"/>{text('正在读取服务配置', 'Loading service configuration')}</>}</div> : <>
      <div className="config-tabs" role="tablist" aria-label={t('Configuration modules')}>
        {modules.map((item, index) => <button type="button" role="tab" key={item.id} id={`${id}-tab-${item.id}`} aria-selected={module === item.id} aria-controls={`${id}-panel-${item.id}`}
          tabIndex={module === item.id ? 0 : -1} disabled={locked} onClick={() => { setModule(item.id); setConnection(undefined); }} onKeyDown={event => tabKey(event, index)}>{labelForModule(item.id, item.title)}</button>)}
      </div>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <div className="config-form" role="tabpanel" id={`${id}-panel-${module}`} aria-labelledby={`${id}-tab-${module}`}>
          <p className="config-module-description">{module === 'system' ? text('管理模型响应时限与生成并发。', 'Response budgets and generation concurrency.') : t(active?.description ?? '')}</p>
          {basic.map(field => renderField(field))}
          {module === 'image' && <section className="config-image-endpoints" aria-label={t('Effective image endpoints')}>
            <strong>{t('Effective image endpoints')}</strong>
            {(['generation', 'edit'] as const).filter(kind => kind === 'generation' || values.DREAMATIC_IMAGE_EDIT_ENABLED !== 'false').map(kind => <div className="config-endpoint-row" key={kind}>
              <span>{t(kind === 'generation' ? 'Generation endpoint' : 'Edit endpoint')}<em>{t(endpoints[kind].custom ? 'Custom endpoint' : 'Automatic endpoint')}</em></span>
              <code>{endpoints[kind].url || text('填写服务地址后自动生成', 'Set a base URL to see the request address')}</code>
              {endpoints[kind].crossOrigin && <p className="config-endpoint-warning">{t('This endpoint belongs to a different service than the base URL. Your image API key will be sent to this endpoint. Check the address before generating.')}</p>}
            </div>)}
          </section>}
          {advanced.length > 0 && <details key={module} className="config-advanced">
            <summary><SlidersHorizontal size={14}/><span>{t('Advanced')}</span><span className="admin-advanced-count">{advanced.length}</span><ChevronDown size={14} className="admin-disclosure-chevron"/></summary>
            <p className="config-help">{t('Optional overrides. Leave unchanged to use the default configuration.')}</p>
            <div className="config-advanced-fields">{advanced.map(field => renderField(field, true))}</div>
          </details>}
        </div>
        {error && <p className="config-error" role="alert">{error}</p>}
        {savedNotice && <p className="admin-settings-feedback is-success" role="status"><CircleCheck size={14}/>{text('配置已保存并生效', 'Configuration saved and applied')}</p>}
        {connection && <p className={`admin-settings-feedback${connection.status === 'reachable' ? ' is-success' : ''}`} role="status"><Wifi size={14}/>{connectionLabels[connection.status] ?? connection.status}{connection.httpStatus ? ` · HTTP ${connection.httpStatus}` : ''} · {connection.durationMs} ms</p>}
        <footer>
          <span className={`admin-save-state${dirty ? ' is-dirty' : ''}`}>{dirty ? <><span/>{text(`${pendingCount} 项未保存更改`, `${pendingCount} unsaved changes`)}</> : <><Check size={13}/>{text('更改已同步', 'Up to date')}</>}</span>
          <div className="admin-settings-actions">
            {['reasoning', 'image', 'video'].includes(module) && <button type="button" disabled={locked || dirty} onClick={() => void testConnection()} title={dirty ? text('请先保存更改再检测', 'Save your changes before testing') : text('只检测已保存的连接，不发起生成', 'Checks the saved connection without generating')}>
              {testing ? <LoaderCircle size={14} className="admin-spin"/> : <Wifi size={14}/>}<span>{text('检测连接', 'Test connection')}</span>
            </button>}
            <button type="button" disabled={locked || !dirty} onClick={reset}><RotateCcw size={14}/><span>{text('重置', 'Reset')}</span></button>
            <button type="submit" className="primary" disabled={locked || !dirty}>{saving ? <LoaderCircle size={14} className="admin-spin"/> : <Save size={14}/>}<span>{saving ? t('Saving…') : text('保存并应用', 'Save and apply')}</span></button>
          </div>
        </footer>
      </form>
    </>}
  </section>;
}
