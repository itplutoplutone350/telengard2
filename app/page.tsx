'use client';
import React, { useEffect, useRef, useState } from 'react';
import Console from '../components/Console';
import Maze from '../components/Maze';

export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const [infoLog, setInfoLog] = useState<string[]>([]);
  const [focusTeam, setFocusTeam] = useState<{ team: string; nonce: number } | null>(null);
  const [extinctTeams, setExtinctTeams] = useState<{ team: string; cause: string }[]>([]);
  const [teamStats, setTeamStats] = useState<{ team: string; alive: number; dead: number }[]>([]);

  return (
    <div style={{ padding: 12, maxWidth: 1200, margin: '0 auto' }}>
      <div>
        <h1 style={{ fontSize: 22, margin: '4px 0 12px' }}>🏰 Telengard</h1>
        <Maze onTeamStats={setTeamStats} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} focusTeam={focusTeam} onExtinct={setExtinctTeams} onReset={() => { setInfoLog([]); setLog([]); setExtinctTeams([]); }} onEvent={(msg, channel) => channel === 'info' ? setInfoLog(l => [...l.slice(-199), msg]) : setLog(l => [...l.slice(-199), msg])} />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Console title="ℹ️ Informazioni richieste" background="#450a0a" log={infoLog} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
          <Console title="⚔️ Eventi di gioco" log={log} showInput={false} rows={10} onTeamClick={(team) => setFocusTeam({ team, nonce: Date.now() })} />
        </div>
      </div>
    </div>
  );
}
