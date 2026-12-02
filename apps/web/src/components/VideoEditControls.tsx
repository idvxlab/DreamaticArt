import { useState } from 'react';
import { useI18n } from '../i18n';
/** Explicit local operations avoid asking a model to infer trim/cover times. */
export function VideoEditControls({busy,onPrompt}:{busy:boolean;onPrompt:(prompt:string)=>void}) {
  const {t}=useI18n();
  const [start,setStart]=useState('0'),[end,setEnd]=useState('5'),[cover,setCover]=useState('0');
  return <details className="video-edit-controls"><summary>{t('Video tools')}</summary>
    <div className="video-time-fields"><label>{t('Start (seconds)')}<input type="number" min="0" step="0.1" value={start} disabled={busy} onChange={e=>setStart(e.target.value)}/></label>
      <label>{t('End (seconds)')}<input type="number" min="0" step="0.1" value={end} disabled={busy} onChange={e=>setEnd(e.target.value)}/></label></div>
    <button type="button" disabled={busy||!start||!end||Number(end)<=Number(start)} onClick={()=>onPrompt(`/trim ${start} ${end}`)}>{t('Trim video')}</button>
    <button type="button" disabled={busy} onClick={()=>onPrompt('/mute')}>{t('Mute video')}</button>
    <label>{t('Cover time (seconds)')}<input type="number" min="0" step="0.1" value={cover} disabled={busy} onChange={e=>setCover(e.target.value)}/></label>
    <button type="button" disabled={busy||!cover} onClick={()=>onPrompt(`/cover ${cover}`)}>{t('Choose video cover')}</button>
    <small>{t('Describe visual changes in the prompt. Regeneration creates a new video; preservation depends on model capabilities.')}</small>
  </details>;
}
