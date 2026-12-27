'use client';
import React, { useEffect, useRef, useState } from 'react';
import Console from '../components/Console';
import Maze from '../components/Maze';

export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const [infoLog, setInfoLog] = useState<string[]>([]);
  const [focusTeam, setFocusTeam] = useState<{ team: string; nonce: number } | null>(null);
  const [extinctTeams, setExtinctTeams] = useState<{ team: string; cause: string }[]>([]);

  return (
    <div style={{ padding: 12, maxWidth: 1200, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, margin: '4px 0 12px' }}>🏰 Telengard</h1>
        <Maze onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} focusTeam={focusTeam} onExtinct={setExtinctTeams} onReset={() => { setInfoLog([]); setLog([]); setExtinctTeams([]); }} onEvent={(msg, channel) => channel === 'info' ? setInfoLog(l => [...l.slice(-199), msg]) : setLog(l => [...l.slice(-199), msg])} />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Console title="ℹ️ Informazioni richieste" background="#450a0a" log={infoLog} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
          <Console title="⚔️ Eventi di gioco" log={log} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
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
