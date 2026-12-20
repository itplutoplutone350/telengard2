'use client';
import React, { useEffect, useRef } from 'react';
import { BasicInterpreter } from '../lib/basicInterpreter';

type Props = {
  log: string[];
  interpreterRef?: React.MutableRefObject<BasicInterpreter | null>;
};

export default function Console({ log, interpreterRef }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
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
    <div style={{ background: '#050505', padding: 12, borderRadius: 6, minHeight: 480, display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 13 }}>
        {log.map((l, i) => {
          const isMonsterAction = /\bAPPEARS!|\bHITS YOU FOR\b|\bIS SLAIN!/.test(l);
          return (
            <div key={i} style={{ marginBottom: 2, color: isMonsterAction ? '#ffffff' : undefined, fontWeight: isMonsterAction ? 700 : undefined }}>{l}</div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input ref={inputRef} placeholder="Type input here and press Enter" style={{ flex: 1, padding: 8, borderRadius: 6, border: '1px solid #333', background:'#0b0b0b', color:'#d9f99d' }} />
        <button type="submit" style={{ padding: '8px 12px', borderRadius:6, background:'#10b981', color:'#000', fontWeight:600 }}>Send</button>
      </form>
    </div>
  );
}
