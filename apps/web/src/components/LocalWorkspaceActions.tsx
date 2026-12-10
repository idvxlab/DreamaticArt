import { useState } from 'react';
import { Grid2X2 } from 'lucide-react';
import { LanguageToggle, useI18n } from '../i18n';

/** Local/desktop-only chrome. Cloud owns its language controls and cannot open host folders. */
export function LocalWorkspaceActions({ runId, assetCount, onError }: { runId?: string; assetCount: number; onError: (message: string) => void }) {
  const { t } = useI18n();
  const [opening, setOpening] = useState(false);
  async function openFolder() {
    if (!runId || opening) return;
    setOpening(true);
    try {
      const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/assets/open`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not open project folder');
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not open project folder'); }
    finally { setOpening(false); }
  }
  return <>
    <button disabled={!runId || opening} title={t('Open project assets folder')} onClick={() => void openFolder()}><Grid2X2 size={15}/>{t('Assets')}<em>{assetCount}</em></button>
    <LanguageToggle/>
  </>;
}
