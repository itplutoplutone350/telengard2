'use client';
import React, { useEffect, useRef, useState } from 'react';
import Console from '../components/Console';
import Maze from '../components/Maze';

export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const [infoLog, setInfoLog] = useState<string[]>([]);
  const [focusTeam, setFocusTeam] = useState<{ team: string; nonce: number } | null>(null);
  const [extinctTeams, setExtinctTeams] = useState<{ team: string; cause: string }[]>([]);
  const [teamStats, setTeamStats] = useState<{ team: string; id: number; icon: string; alive: number; dead: number; crowns: number }[]>([]);

  return (
    <div style={{ padding: 12, maxWidth: 1200, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, margin: '4px 0 4px' }}>🏰 Telengard <span style={{ fontSize: 13, color: '#9ca3af', fontWeight: 400 }}>v1.1</span></h1>
        <div style={{ margin: '0 0 12px' }}><a href="/istruzioni.html" target="_blank" rel="noreferrer" style={{ fontSize: 14, color: '#93c5fd' }}>📖 Vedi istruzioni</a></div>
        <Maze onTeamStats={setTeamStats} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} focusTeam={focusTeam} onExtinct={setExtinctTeams} onReset={() => { setInfoLog([]); setLog([]); setExtinctTeams([]); }} onEvent={(msg, channel) => channel === 'info' ? setInfoLog(l => [...l.slice(-199), msg]) : setLog(l => [...l.slice(-199), msg])} />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Console title="ℹ️ Informazioni richieste" background="#450a0a" log={infoLog} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
          <Console title="⚔️ Eventi di gioco" log={log} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
        </div>
        <div style={{ background: '#111827', border: '1px solid #374151', borderRadius: 6, padding: '8px 10px', marginTop: 12 }}>
          <strong>📊 Team: vivi (blu) e morti (rosso)</strong>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 160, overflowX: 'auto', marginTop: 8 }}>
            {[...teamStats].sort((a, b) => b.alive - a.alive || b.dead - a.dead).map(t => (
              <button key={t.team} title={`${t.team}: ${t.alive} vivi, ${t.dead} morti`} onClick={() => setFocusTeam({ team: t.team, nonce: Date.now() })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', padding: 0, minWidth: 18 }}>
                <span style={{ fontSize: 10, color: '#f87171' }}>{t.dead || ''}</span>
                <span style={{ display: 'block', width: 14, height: Math.max(0, t.dead * 6), background: '#dc2626' }} />
                <span style={{ display: 'block', width: 14, height: Math.max(2, t.alive * 6), background: '#2563eb' }} />
                <span style={{ fontSize: 10, color: '#22c55e', fontWeight: 700 }}>{t.crowns ? `👑${t.crowns}` : ''}</span><span style={{ fontSize: 10, color: '#93c5fd' }}>{t.alive}</span><span style={{ fontSize: 10, color: '#e5e7eb' }}>#{t.id} {t.icon}</span>
              </button>
            ))}
          </div>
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
