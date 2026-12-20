'use client';
import React, { useEffect, useRef } from 'react';
import { BasicInterpreter } from '../lib/basicInterpreter';

type Props = {
  log: string[];
  interpreterRef?: React.MutableRefObject<BasicInterpreter | null>;
  title?: string;
  showInput?: boolean;
  rows?: number;
};

export default function Console({ log, interpreterRef, title, showInput = true, rows = 12 }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log.length]);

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
    <div style={{ background: '#050505', padding: 12, borderRadius: 6, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 260 }}>
      {title && <div style={{ fontSize: 13, fontWeight: 700, color: '#fde68a', marginBottom: 6 }}>{title}</div>}
      {/* Finestra a righe fisse: 12 righe visibili, oltre appare la barra di scroll */}
      <div ref={logRef} style={{ height: `calc(${rows} * 1.45em)`, overflowY: 'auto', overflowX: 'hidden', whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.45, paddingRight: 6 }}>
        {log.map((l, i) => {
          const isMonsterAction = /\bAPPEARS!|\bHITS YOU FOR\b|\bIS SLAIN!/.test(l);
          return (
            <div key={i} style={{ marginBottom: 2, color: isMonsterAction ? '#ffffff' : undefined, fontWeight: isMonsterAction ? 700 : undefined }}>{l}</div>
          );
        })}
      </div>

      {showInput && <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input ref={inputRef} placeholder="Type input here and press Enter" style={{ flex: 1, padding: 8, borderRadius: 6, border: '1px solid #333', background:'#0b0b0b', color:'#d9f99d' }} />
        <button type="submit" style={{ padding: '8px 12px', borderRadius:6, background:'#10b981', color:'#000', fontWeight:600 }}>Send</button>
      </form>}
    </div>
  );
}
