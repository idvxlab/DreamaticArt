import { useEffect, useRef, useState } from 'react';
import { cloudAccount } from '../cloud-client';
export function DesktopSidebarResize() {
  const handle = useRef<HTMLDivElement>(null);
  const key = `desktop-sidebar-width:${cloudAccount?.id}`;
  const [width, setWidth] = useState(() => { try { return Math.max(218, Math.min(320, Number(localStorage.getItem(key)) || 250)); } catch { return 250; } });
  useEffect(() => { handle.current?.parentElement?.parentElement?.style.setProperty('--desktop-sidebar-width', `${width}px`); try { localStorage.setItem(key, String(width)); } catch {} }, [key, width]);
  return <div ref={handle} className="desktop-sidebar-resize" role="separator" aria-label="Sidebar width / 侧栏宽度" aria-orientation="vertical" aria-valuemin={218} aria-valuemax={320} aria-valuenow={width} tabIndex={0}
    onKeyDown={event => { if (['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); setWidth(value => Math.max(218, Math.min(320, value + (event.key === 'ArrowLeft' ? -10 : 10)))); } }}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { const left = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect().left || 0; setWidth(Math.max(218, Math.min(320, event.clientX - left))); } }}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}/>
}
