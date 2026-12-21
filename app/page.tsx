'use client';
import React, { useEffect, useRef, useState } from 'react';
import { BasicInterpreter } from '../lib/basicInterpreter';
import { TelengardRuntime } from '../lib/telengardRuntime';
import Console from '../components/Console';
import Maze from '../components/Maze';

export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const [infoLog, setInfoLog] = useState<string[]>([]);
  const [focusTeam, setFocusTeam] = useState<{ team: string; nonce: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [extinctTeams, setExtinctTeams] = useState<{ team: string; cause: string }[]>([]);
  const interpRef = useRef<BasicInterpreter | null>(null);

  // IO for runtime / interpreter
  const io = {
    print: (line: string) => setLog(l => [...l.slice(-199), line]),
    input: async (prompt?: string) => {
      setLog(l => [...l.slice(-199), prompt ?? 'INPUT: (type and press Enter)']);
      return await new Promise<string>(resolve => {
        if (!interpRef.current) {
          resolve('');
          return;
        }
        interpRef.current.setInputResolver(resolve);
      });
    },
    debug: (m?: string) => setLog(l => [...l.slice(-199), `[debug] ${m ?? ''}`]),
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
    <div style={{ padding: 12, maxWidth: 900, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, margin: '4px 0 12px' }}>🏰 Telengard</h1>
        <Maze focusTeam={focusTeam} onExtinct={setExtinctTeams} onReset={() => { setInfoLog([]); setLog([]); setExtinctTeams([]); }} onEvent={(msg, channel) => channel === 'info' ? setInfoLog(l => [...l.slice(-199), msg]) : setLog(l => [...l.slice(-199), msg])} />
        <button onClick={startBasic} disabled={running} style={{ marginBottom: 8, padding: '8px 12px', borderRadius: 8, border: '1px solid #444', background: '#1f2937', color: '#fff', cursor: 'pointer' }}>
          ▶️ Avvia console BASIC
        </button>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Console title="ℹ️ Informazioni richieste" background="#450a0a" log={infoLog} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
          <Console title="⚔️ Eventi di gioco" log={log} interpreterRef={interpRef} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
        </div>
        <div style={{ background: '#111827', border: '1px solid #374151', borderRadius: 6, padding: '8px 10px', marginTop: 12, fontSize: 13, height: 300, overflowY: 'auto', lineHeight: '20px' }}>
          <strong>🪦 Elenco team deceduti</strong>
          {extinctTeams.length === 0
            ? <div style={{ color: '#9ca3af' }}>Non ci sono team estinti.</div>
            : extinctTeams.map(e => {
              const match = e.cause.match(/\[\[(.+?)\]\]/);
              return <div key={e.team}>🪦 {e.team} — causa: {match
                ? <>sterminato da <button onClick={() => setFocusTeam({ team: match[1], nonce: Date.now() })} style={{ background: 'none', border: 'none', color: '#facc15', textDecoration: 'underline', cursor: 'pointer', fontSize: 13, padding: 0 }}>{match[1]}</button></>
                : e.cause}</div>;
            })}
        </div>
      </div>
    </div>
  );
}
