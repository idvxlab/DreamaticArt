import { imageEndpoints, imageEndpointUpdates } from '@dreamatic/project-data/image-endpoints';
import { UpdateSettings } from './Updates';
import { isDesktopUpdate, registerUpdateFlush } from '../update-state';
import { useI18n } from "../i18n";
import { Save, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RuntimeConfig } from "../api";
interface SettingsModalProps { initial: RuntimeConfig; onClose: () => void; onSave: (config: RuntimeConfig & { textApiKey?: string; searchApiKey?: string; imageApiKey?: string }) => Promise<void> }
export function SettingsModal({ initial, onClose, onSave }: SettingsModalProps) {
  const { t } = useI18n();
  const [values, setValues] = useState(initial.values);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [module, setModule] = useState(initial.modules[0]!.id);
  const [endpointsReset, setEndpointsReset] = useState(false);
  const effectiveImageEndpoints=imageEndpoints(values);
  const [saving, setSaving] = useState(false), [error, setError] = useState<string>();
  const modules = isDesktopUpdate() ? [...initial.modules, { id: 'updates', title: 'System updates', description: '' }] : initial.modules;
  const updateTab = module === 'updates';
  const draft = useRef({ values, secrets }); draft.current = { values, secrets };
  useEffect(() => {
    if (!isDesktopUpdate()) return;
    return registerUpdateFlush(async () => {
      if (Object.entries(draft.current.values).some(([key, value]) => value !== initial.values[key]) || Object.values(draft.current.secrets).some(Boolean)) throw new Error('Save settings before updating');
    });
  }, [initial]);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => { dialog.current?.querySelector<HTMLButtonElement>('[role="tab"]')?.focus(); }, []);
  async function submit() {
    setSaving(true); setError(undefined);
    try { await onSave({ ...initial, values: Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== initial.values[key])), secrets }); }
    catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not save configuration")); }
    finally { setSaving(false); }
  }
  const fields = initial.fields.filter((field) => field.module === module);
  const activeModule = modules.find((item) => item.id === module)!;
  const basicKeysByModule: Record<string, string[]> = {
    video: ["DREAMATIC_VIDEO_ENABLED", "DREAMATIC_VIDEO_PROVIDER", "DREAMATIC_VIDEO_BASE_URL", "DREAMATIC_VIDEO_API_KEY", "DREAMATIC_VIDEO_MODEL", "DREAMATIC_VIDEO_DEFAULT_DURATION", "DREAMATIC_VIDEO_DEFAULT_RATIO", "DREAMATIC_VIDEO_DEFAULT_RESOLUTION"],
    reasoning: ["DREAMATIC_PROVIDER_TYPE", "DREAMATIC_BASE_URL", "DREAMATIC_API_KEY", "DREAMATIC_MODEL"],
    image: ["DREAMATIC_IMAGE_BASE_URL", "DREAMATIC_IMAGE_API_KEY", "DREAMATIC_IMAGE_MODEL", "DREAMATIC_IMAGE_DEFAULT_SIZE", "DREAMATIC_IMAGE_EDIT_ENABLED", "DREAMATIC_IMAGE_EDIT_MODEL"],
    system: ["DREAMATIC_SITE_URL", "DREAMATIC_WORKSPACE", "DREAMATIC_PREVENT_IDLE_SLEEP"],
  };
  const basicKeys = basicKeysByModule[module];
  const basicFields = fields.filter(field => !basicKeys || basicKeys.includes(field.key));
  const advancedFields = fields.filter(field => basicKeys && !basicKeys.includes(field.key));
  const renderFields = (selected: RuntimeConfig["fields"]) => selected.map((field) => { const secret = field.type === "secret", value = (secret ? secrets[field.key] : values[field.key]) ?? "";
            const update = (next: string) => {
              if(secret) {setSecrets(current=>({...current,[field.key]:next}));return;}
              const patch=imageEndpointUpdates(values,{[field.key]:next});
              if(Object.keys(patch).some(key=>key !== field.key))setEndpointsReset(true);
              setValues(current=>({...current,...patch}));
            };
            return <label key={field.key}><span>{t(field.label)}{secret && <em>{initial.secretConfigured[field.key] ? t("Configured; leave blank to keep") : t("Not configured separately")}</em>}{field.restartRequired && <em>{t("Restart required")}</em>}</span><code className="config-env-key">{field.key}</code>
              {field.options ? <select aria-label={t(field.label)} value={value} disabled={saving} onChange={(event) => update(event.target.value)}>{(field.options.includes(value) ? field.options : [value, ...field.options]).map((option) => <option key={option} value={option}>{t(option) || t("Automatic / default")}</option>)}</select> : <input aria-label={t(field.label)} type={secret ? "password" : field.type === "number" ? "number" : "text"} value={value} disabled={saving} min={field.min} max={field.max} step={field.type === "number" ? 1 : undefined} placeholder={secret ? t("Leave blank to keep the current key") : field.example} autoComplete={secret ? "new-password" : "off"} onChange={(event) => update(event.target.value)} />}
              <small className="config-example">{t("Example:")} <code>{field.example}</code></small>{field.description && <small className="config-help">{t(field.description)}</small>}
            </label>;
          });
  return <div className="modal-backdrop config-backdrop" role="presentation" onMouseDown={() => { if (!saving) onClose(); }}>
    <section ref={dialog} className="settings-modal config-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => {
      if (event.key === "Escape" && !saving) onClose();
      if (event.key === "Tab") { const controls = [...dialog.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"], summary')].filter(control => control.getClientRects().length > 0); const first = controls[0], last = controls.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
    }}>
      <header><div className="settings-icon"><SlidersHorizontal size={17} /></div><span><strong id="settings-title">{t("Settings")}</strong><small>{t(updateTab ? "Keep your desktop app up to date." : "Read and save the project .env configuration")}</small></span><button type="button" title={t("Close settings")} aria-label={t("Close settings")} disabled={saving} onClick={onClose}><X size={16} /></button></header>
      {!updateTab && <div className="config-source"><code title={initial.envPath}>{initial.envPath}</code><span>{t(initial.pendingApply ? "The configuration file has changes waiting to be applied. Save to apply them." : "Changes apply automatically after saving, including to existing conversations.")}</span></div>}
      <div className="config-tabs" role="tablist" aria-label={t("Configuration modules")}>{modules.map((item, index) => <button type="button" key={item.id} id={`config-tab-${item.id}`} role="tab" aria-selected={module === item.id} aria-controls={`config-panel-${item.id}`} tabIndex={module === item.id ? 0 : -1} onClick={() => setModule(item.id)} onKeyDown={(event) => {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) { event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? modules.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + modules.length) % modules.length; setModule(modules[next]!.id); dialog.current?.querySelector<HTMLButtonElement>(`#config-tab-${modules[next]!.id}`)?.focus(); }
      }}>{t(item.title)}</button>)}</div>
      {updateTab ? <><div className="desktop-updates-tab" role="tabpanel" id="config-panel-updates" aria-labelledby="config-tab-updates"><UpdateSettings /></div><footer><button type="button" onClick={onClose}>{t('Close updates')}</button></footer></> : <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="config-form" role="tabpanel" id={`config-panel-${module}`} aria-labelledby={`config-tab-${module}`}><p className="config-module-description">{t(activeModule.description)}</p>
          {renderFields(basicFields)}
          {module === 'image' && <section className="config-image-endpoints" aria-label={t('Effective image endpoints')}>
            <strong>{t('Effective image endpoints')}</strong>
            <p>{t('These are the addresses used for image requests. Custom endpoints override the base URL.')}</p>
            {endpointsReset && <p role="status">{t('Standard endpoints from the previous base URL were reset to automatic.')}</p>}
            {(['generation','edit'] as const).filter(kind=>kind === 'generation' || values.DREAMATIC_IMAGE_EDIT_ENABLED !== 'false').map(kind=>{
              const endpoint=effectiveImageEndpoints[kind];
              const key=kind === 'generation' ? 'DREAMATIC_IMAGE_GENERATION_ENDPOINT' : 'DREAMATIC_IMAGE_EDIT_ENDPOINT';
              return <div className="config-endpoint-row" key={kind}>
                <span>{t(kind === 'generation' ? 'Generation endpoint' : 'Edit endpoint')}<em>{t(endpoint.custom ? 'Custom endpoint' : 'Automatic endpoint')}</em></span>
                <code>{endpoint.url}</code>
                {endpoint.crossOrigin && <p className="config-endpoint-warning" role="alert">{t('This endpoint belongs to a different service than the base URL. Your image API key will be sent to this endpoint. Check the address before generating.')}</p>}
                {endpoint.custom && <button type="button" disabled={saving} onClick={()=>setValues(current=>({...current,[key]:''}))}>{t('Use automatic endpoint')}</button>}
              </div>;
            })}
          </section>}
          {advancedFields.length > 0 && <details key={module} className="config-advanced"><summary>{t("Advanced")}</summary><p className="config-help">{t("Optional overrides. Leave unchanged to use the default configuration.")}</p><div className="config-advanced-fields">{renderFields(advancedFields)}</div></details>}
        </div>
        {error && <p className="config-error" role="alert">{error}</p>}
        <footer><button type="button" disabled={saving} onClick={onClose}>{t("Cancel")}</button><button type="submit" className="primary" disabled={saving}><Save size={14} />{saving ? t("Saving…") : t("Save configuration")}</button></footer>
      </form>}
    </section>
  </div>;
}
