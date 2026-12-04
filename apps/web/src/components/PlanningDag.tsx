import { useId, useMemo, useRef, useState } from 'react';
import type { PlanningGraph } from '@dreamatic/project-data';
import { useI18n } from '../i18n';
import { layoutPlanningGraph } from '../planning-dag';
export function PlanningDag({ graph, onOpenPlan }: { graph: PlanningGraph; onOpenPlan: () => void }) {
  const { t } = useI18n(); const marker = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1), [selection, select] = useState('');
  const layout = useMemo(() => { try { return layoutPlanningGraph(graph); } catch { return undefined; } }, [graph]);
  const node = graph.nodes.find(n => n.id === selection);
  return <div className="planning-dag">
    <div className="planning-dag-toolbar"><span>{t('Revision')} {graph.revision} · {t(graph.frozen ? 'Frozen plan' : 'Planning draft')} · {t(graph.phase)}</span><div>
      <button type="button" disabled={zoom <= .6} onClick={() => setZoom(z => Math.max(.6, z - .2))} aria-label={t('Zoom out')}>−</button>
      <button type="button" onClick={() => { setZoom(1); select(''); viewport.current?.scrollTo({ left: 0, top: 0 }); }}>{t('Reset view')}</button>
      <button type="button" disabled={zoom >= 1.6} onClick={() => setZoom(z => Math.min(1.6, z + .2))} aria-label={t('Zoom in')}>+</button>
      <button type="button" onClick={onOpenPlan}>{t('Open planning document')}</button>
    </div></div>
    <p className="planning-dag-legend"><span>━━ {t('Artifact dependency')}</span><span>┄┄ {t('Design rationale')}</span><span>{t('Select a node for details')}</span></p>
    <p className="planning-dag-legend"><span>● {t('Planned')}</span><span className="dag-running-label">● {t('Generating')}</span><span className="dag-saved-label">● {t('Saved')}</span><span className="dag-failed-label">● {t('Failed / blocked')}</span></p>
    {!layout ? <p role="alert">{t('Planning graph is invalid. Open the planning document for details.')}</p> : !layout.nodes.length ? <p className="overview-notice">{t('The graph appears after Designer accepts its first plan.')}</p> : <>
      <div ref={viewport} className="planning-dag-scroll" role="region" aria-label={t('Design planning DAG')} tabIndex={0}>
        <div style={{ width: layout.width * zoom, height: layout.height * zoom }}><div className="planning-dag-stage" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}>
          <svg width={layout.width} height={layout.height} aria-hidden="true" className="planning-dag-edges"><defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="#8d9786" /></marker></defs>
            {graph.edges.map((edge, i) => {
              const from = layout.nodes.find(n => n.id === edge.from)!, to = layout.nodes.find(n => n.id === edge.to)!;
              const x = from.x + 224, y = from.y + 48, endX = to.x, endY = to.y + 48;
              return <path key={`${edge.from}-${edge.to}-${i}`} d={`M${x},${y} C${x + 28},${y} ${endX - 28},${endY} ${endX},${endY}`} fill="none" stroke="#8d9786" strokeWidth="1.5" strokeDasharray={edge.kind === 'reasoning' ? '5 4' : undefined} markerEnd={`url(#${marker})`}><title>{edge.label}</title></path>;
            })}
          </svg>
          {layout.nodes.map(n => <button key={n.id} type="button" className={`planning-dag-node state-${n.status} ${selection === n.id ? 'selected' : ''}`} style={{ left: n.x, top: n.y }} onClick={() => select(n.id)} aria-pressed={selection === n.id} aria-label={`${t(n.kind)}: ${n.title}`}>
            <small>{t(n.kind)} · {t(n.status === 'running' ? 'Generating' : n.status === 'succeeded' ? 'Saved' : n.status === 'planned' ? 'Planned' : n.status)}</small><strong title={n.title}>{n.title}</strong><span>{n.sourceId}{n.deliverable ? ` · ${t('Deliverable')}` : ''}</span>
          </button>)}
        </div></div>
      </div>
      {node && <section className="planning-dag-detail" aria-label={t('Selected node')}><strong>{node.title}</strong><p>{node.description}</p><p>{t('Status')}: {t(node.status)} · {t('Requirements')}: {node.requirements.join(', ') || '—'}</p><p>{t('Inputs')}: {graph.edges.filter(e => e.to === node.id).map(e => graph.nodes.find(n => n.id === e.from)?.title).join(', ') || '—'}</p><p>{t('Outputs')}: {graph.edges.filter(e => e.from === node.id).map(e => graph.nodes.find(n => n.id === e.to)?.title).join(', ') || '—'}</p></section>}
    </>}
  </div>;
}
