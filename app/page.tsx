'use client';
import React, { useEffect, useRef, useState } from 'react';
import { BasicInterpreter } from '../lib/basicInterpreter';
import { TelengardRuntime } from '../lib/telengardRuntime';
import Console from '../components/Console';
import StatsPanel from '../components/StatsPanel';
import Maze from '../components/Maze';

export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const interpRef = useRef<BasicInterpreter | null>(null);

  // IO for runtime / interpreter
  const io = {
    print: (line: string) => setLog(l => [...l, line]),
    input: async (prompt?: string) => {
      setLog(l => [...l, prompt ?? 'INPUT: (type and press Enter)']);
      return await new Promise<string>(resolve => {
        if (!interpRef.current) {
          resolve('');
          return;
        }
        interpRef.current.setInputResolver(resolve);
      });
    },
    debug: (m?: string) => setLog(l => [...l, `[debug] ${m ?? ''}`]),
  };

  const startBasic = () => {
    (async () => {
      setLog([]);
      setRunning(true);
      try {
        const res = await fetch('/telengard.bas');
        if (!res.ok) {
          setLog(l => [...l, 'Error: telengard.bas not found in /public. Put the BASIC listing at public/telengard.bas']);
          setRunning(false);
          return;
        }
        const src = await res.text();
        const interp = new BasicInterpreter(src, io);
        interpRef.current = interp;
        await interp.runAll();
        setLog(l => [...l, 'Program finished (interpreter ended).']);
      } catch (e: any) {
        setLog(l => [...l, `Runtime error: ${e?.message ?? String(e)}`]);
      } finally {
        setRunning(false);
      }
    })();
  };

  return (
    <div style={{ padding: 16, display: 'grid', gridTemplateColumns: '1fr 360px', gap: 16 }}>
      <div>
        <h1>Telengard — BASIC Interpreter (browser)</h1>
        <Maze onEvent={(msg) => setLog(l => [...l, msg])} />
        <button onClick={startBasic} disabled={running} style={{ marginBottom: 8, padding: '8px 12px', borderRadius: 8, border: '1px solid #444', background: '#1f2937', color: '#fff', cursor: 'pointer' }}>
          ▶️ Avvia console BASIC
        </button>
        <Console log={log} interpreterRef={interpRef} />
      </div>
      <aside>
        <StatsPanel />
        <div style={{ marginTop: 12, fontSize: 12, color: '#9ca3af' }}>
          <div>Status: {running ? 'Running' : 'Stopped'}</div>
          <div style={{ marginTop: 8 }}>
            NOTE: Place the full Telengard BASIC listing at <code>/public/telengard.bas</code>.
          </div>
        </div>
      </aside>
    </div>
  );
}
