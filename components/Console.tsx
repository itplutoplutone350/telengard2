'use client';
import React, { useEffect, useRef } from 'react';
import { BasicInterpreter } from '../lib/basicInterpreter';

type Props = {
  log: string[];
  interpreterRef?: React.MutableRefObject<BasicInterpreter | null>;
  title?: string;
  showInput?: boolean;
  rows?: number;
  onTeamClick?: (team: string) => void;
  background?: string;
};

export default function Console({ log, interpreterRef, title, showInput = true, rows = 12, onTeamClick, background = '#050505' }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  // Segui il fondo solo se l'utente è già in fondo: se sta rileggendo
  // eventi vecchi (o l'elenco team), i nuovi arrivi non devono strapparlo via.
  const stickToBottomRef = useRef(true);
  const [hasNewBelow, setHasNewBelow] = React.useState(false);

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setHasNewBelow(false);
    } else {
      setHasNewBelow(true);
    }
  }, [log.length]);

  const onScroll = () => {
    const el = logRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    stickToBottomRef.current = nearBottom;
    if (nearBottom) setHasNewBelow(false);
  };

  const jumpToBottom = () => {
    const el = logRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    el.scrollTop = el.scrollHeight;
    setHasNewBelow(false);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = inputRef.current?.value ?? '';
    inputRef.current!.value = '';
    if (interpreterRef?.current) {
      const interp = interpreterRef.current;
      const resolver = interp.getInputResolver();
      if (resolver) resolver(v);
    }
  };

  return (
    <div style={{ background, padding: 12, borderRadius: 6, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 260 }}>
      <style>{'@keyframes crownBlink { 50% { opacity: 0.25; } }'}</style>{title && <div style={{ fontSize: 13, fontWeight: 700, color: '#fde68a', marginBottom: 6 }}>{title}</div>}
      {/* Finestra a righe fisse: 12 righe visibili, oltre appare la barra di scroll */}
      <div ref={logRef} onScroll={onScroll} style={{ height: `calc(${rows} * 1.45em)`, overflowY: 'auto', overflowX: 'hidden', whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.45, paddingRight: 6 }}>
        {log.map((l, i) => {
          const isMonsterAction = /\bAPPEARS!|\bHITS YOU FOR\b|\bIS SLAIN!/.test(l);
          const isCrown = l.includes('👑') && (l.includes('ANNUNCIO SPECIALE') || l.includes('ha preso la Corona') || l.includes('VINCE'));
          const parts = l.split(/\[\[([^\]]+)\]\]/g);
          return (
            <div key={i} style={{ marginBottom: 2, color: isCrown ? '#4ade80' : isMonsterAction ? '#ffffff' : undefined, fontWeight: isCrown || isMonsterAction ? 700 : undefined, animation: isCrown ? 'crownBlink 1s step-start infinite' : undefined }}>
              {parts.map((part, j) => j % 2 === 1
                ? <button key={j} onClick={() => onTeamClick?.(part)} title="Focalizza la mappa su questo team"
                    style={{ background: 'none', border: 'none', padding: 0, color: '#fde68a', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', fontWeight: 700 }}>{part}</button>
                : <span key={j}>{part}</span>)}
            </div>
          );
        })}
      </div>

      {hasNewBelow && (
        <button onClick={jumpToBottom} style={{ alignSelf: 'flex-end', marginTop: 6, padding: '4px 10px', borderRadius: 999, border: '1px solid #444', background: '#1f2937', color: '#fde68a', cursor: 'pointer', fontSize: 12 }}>
          ⬇ Nuovi messaggi
        </button>
      )}

      {showInput && <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input ref={inputRef} placeholder="Scrivi qui e premi Invio" style={{ flex: 1, padding: 8, borderRadius: 6, border: '1px solid #333', background:'#0b0b0b', color:'#d9f99d' }} />
        <button type="submit" style={{ padding: '8px 12px', borderRadius:6, background:'#10b981', color:'#000', fontWeight:600 }}>Invia</button>
      </form>}
    </div>
  );
}
