'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

type Pos = { x: number; y: number };
const COLS = 15;
const ROWS = 11;
const GW = COLS * 2 + 1;
const GH = ROWS * 2 + 1;
const MONSTERS = ['👹', '👺', '💀', '🧌', '🐉'];
const OBJECTS = ['💰', '🗝️', '🧪', '⚔️', '🛡️'];

// Labirinto a caselle: true = muro, false = pavimento.
// Grafica e movimento leggono LA STESSA casella: se vedi pavimento, ci puoi andare.
function generateMaze(): boolean[][] {
  const grid: boolean[][] = Array.from({ length: GH }, () => Array(GW).fill(true));
  const stack: Pos[] = [{ x: 0, y: 0 }];
  const visited = new Set<string>(['0,0']);
  grid[1][1] = false;
  const dirs = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = dirs.filter(d => {
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      return nx >= 0 && nx < COLS && ny >= 0 && ny < ROWS && !visited.has(`${nx},${ny}`);
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(Math.random() * options.length)];
    const nx = cur.x + d.dx, ny = cur.y + d.dy;
    grid[cur.y * 2 + 1 + d.dy][cur.x * 2 + 1 + d.dx] = false; // muro tra le due celle
    grid[ny * 2 + 1][nx * 2 + 1] = false;
    visited.add(`${nx},${ny}`);
    stack.push({ x: nx, y: ny });
  }
  // Qualche apertura extra per creare giri alternativi
  for (let i = 0; i < 10; i++) {
    const x = 1 + Math.floor(Math.random() * (GW - 2));
    const y = 1 + Math.floor(Math.random() * (GH - 2));
    if ((x % 2 === 0) !== (y % 2 === 0)) grid[y][x] = false;
  }
  return grid;
}

export default function Maze({ onEvent }: { onEvent?: (msg: string) => void }) {
  const [seed, setSeed] = useState(0);
  const grid = useMemo(() => generateMaze(), [seed]);
  const [player, setPlayer] = useState<Pos>({ x: 1, y: 1 });
  const [hp, setHp] = useState(20);
  const [gold, setGold] = useState(0);
  const [level, setLevel] = useState(1);
  const [potions, setPotions] = useState(1);
  const [defending, setDefending] = useState(false);
  const [message, setMessage] = useState('Esplora il labirinto: frecce, WASD o pulsanti. I mostri possono apparire a caso e si muovono.');
  const [monsters, setMonsters] = useState<{ pos: Pos; icon: string; hp: number }[]>([]);
  const [objects, setObjects] = useState<{ pos: Pos; icon: string }[]>([]);
  const exit = useMemo<Pos>(() => ({ x: GW - 2, y: GH - 2 }), []);

  const isFloor = useCallback((x: number, y: number) =>
    x >= 0 && x < GW && y >= 0 && y < GH && !grid[y][x], [grid]);

  const randomFloor = useCallback((exclude: Pos[]): Pos => {
    for (;;) {
      const p = { x: 1 + Math.floor(Math.random() * (GW - 2)), y: 1 + Math.floor(Math.random() * (GH - 2)) };
      if (isFloor(p.x, p.y) && !exclude.some(e => e.x === p.x && e.y === p.y)) return p;
    }
  }, [isFloor]);

  // Nuovo livello: oggetti sparsi, NESSUN mostro garantito.
  useEffect(() => {
    const taken: Pos[] = [{ x: 1, y: 1 }, exit];
    const os = OBJECTS.map(icon => { const pos = randomFloor(taken); taken.push(pos); return { pos, icon }; });
    setObjects(os);
    setMonsters([]);
    setPlayer({ x: 1, y: 1 });
  }, [seed, exit, randomFloor]);

  const say = (msg: string) => { setMessage(msg); onEvent?.(msg); };

  // A ogni turno: i mostri si muovono a caso; con probabilità ~18% ne appare uno nuovo (max 5).
  const monsterTurn = useCallback((playerPos: Pos, current: { pos: Pos; icon: string; hp: number }[]) => {
    let next = current.map(m => {
      if (Math.random() < 0.4) return m;
      const dirs = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]
        .filter(d => isFloor(m.pos.x + d.dx, m.pos.y + d.dy));
      if (!dirs.length) return m;
      const d = dirs[Math.floor(Math.random() * dirs.length)];
      const pos = { x: m.pos.x + d.dx, y: m.pos.y + d.dy };
      if (pos.x === playerPos.x && pos.y === playerPos.y) return m;
      return { ...m, pos };
    });
    if (next.length < 5 && Math.random() < 0.18) {
      const pos = randomFloor([playerPos, exit, ...next.map(m => m.pos)]);
      const icon = MONSTERS[Math.floor(Math.random() * MONSTERS.length)];
      next = [...next, { pos, icon, hp: 6 + level * 2 }];
      say(`${icon} Un mostro appare nel labirinto e inizia a muoversi!`);
    }
    setMonsters(next);
    return next;
  }, [isFloor, randomFloor, exit, level]);

  const move = useCallback((dx: number, dy: number) => {
    const next = { x: player.x + dx, y: player.y + dy };
    if (!isFloor(next.x, next.y)) { say('🧱 Un muro blocca il passaggio.'); return; }

    const monster = monsters.find(m => m.pos.x === next.x && m.pos.y === next.y);
    if (monster) {
      const dmg = 3 + Math.floor(Math.random() * 5);
      const counter = defending ? Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * 4);
      setDefending(false);
      setHp(h => Math.max(0, h - counter));
      if (monster.hp - dmg <= 0) {
        const loot = 10 + Math.floor(Math.random() * 40);
        setGold(g => g + loot);
        const rest = monsters.filter(m => m !== monster);
        say(`${monster.icon} Mostro ucciso! +${loot} oro, subiti ${counter} danni.`);
        setPlayer(next);
        monsterTurn(next, rest);
      } else {
        const updated = monsters.map(m => m === monster ? { ...m, hp: m.hp - dmg } : m);
        say(`${monster.icon} Colpisci il mostro per ${dmg} (HP mostro ${monster.hp - dmg}). Contrattacco: ${counter} danni.`);
        monsterTurn(player, updated);
      }
      return;
    }

    const object = objects.find(o => o.pos.x === next.x && o.pos.y === next.y);
    if (object) {
      setObjects(os => os.filter(o => o !== object));
      if (object.icon === '💰') { const g = 20 + Math.floor(Math.random() * 60); setGold(v => v + g); say(`💰 Tesoro trovato: +${g} oro!`); }
      else if (object.icon === '🧪') { setPotions(p => p + 1); say('🧪 Pozione raccolta! Usala con Pozione (E).'); }
      else say(`${object.icon} Oggetto raccolto!`);
    } else if (next.x === exit.x && next.y === exit.y) {
      say('🚪 Uscita trovata! Nuovo livello del dungeon…');
      setLevel(l => l + 1);
      setHp(h => h + 5);
      setSeed(s => s + 1);
      return;
    } else {
      say('Ti muovi nel labirinto…');
    }
    setPlayer(next);
    monsterTurn(next, monsters);
  }, [player, monsters, objects, exit, isFloor, defending, monsterTurn]);

  const attack = useCallback(() => {
    const adjacent = monsters.find(m => Math.abs(m.pos.x - player.x) + Math.abs(m.pos.y - player.y) === 1);
    if (!adjacent) { say('⚔️ Nessun mostro adiacente. Avvicinati prima.'); return; }
    move(adjacent.pos.x - player.x, adjacent.pos.y - player.y);
  }, [monsters, player, move]);

  const defend = () => { setDefending(true); say('🛡️ In difesa: il prossimo contrattacco farà meno danni.'); monsterTurn(player, monsters); };
  const drinkPotion = () => {
    if (potions <= 0) { say('🧪 Nessuna pozione rimasta.'); return; }
    setPotions(p => p - 1); setHp(h => h + 10); say('🧪 Pozione bevuta: +10 HP.');
  };
  const flee = () => {
    const dirs = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]
      .filter(d => isFloor(player.x + d.dx, player.y + d.dy));
    if (!dirs.length) { say('🏃 Nessuna via di fuga!'); return; }
    const d = dirs[Math.floor(Math.random() * dirs.length)];
    say('🏃 Fuggi in una direzione a caso!');
    move(d.dx, d.dy);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') { e.preventDefault(); move(0, -1); }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); move(1, 0); }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); move(0, 1); }
      else if (k === 'arrowleft' || k === 'a') { e.preventDefault(); move(-1, 0); }
      else if (k === 'f' || k === ' ') { e.preventDefault(); attack(); }
      else if (k === 'q') defend();
      else if (k === 'e') drinkPotion();
      else if (k === 'r') flee();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const btn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid #444', background: '#1f2937', color: '#fff', fontSize: 18, cursor: 'pointer', minWidth: 52 };

  return (
    <div style={{ background: '#111827', padding: 12, borderRadius: 8, marginBottom: 16 }}>
      <style>{`@keyframes telengard-blink { 0%,100% { opacity: 1; transform: scale(1.15); } 50% { opacity: 0.15; transform: scale(0.9); } } .telengard-player { animation: telengard-blink 0.8s steps(1) infinite; display:inline-block; }`}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <strong>🗺️ Labirinto — Livello {level} <span style={{color:'#9ca3af',fontSize:11}}>(muri a caselle v3)</span></strong>
        <span>❤️ HP {hp} · 💰 Oro {gold} · 🧪 Pozioni {potions}{defending ? ' · 🛡️ in difesa' : ''}</span>
        <button onClick={() => { setSeed(s => s + 1); setHp(20); say('Nuovo labirinto generato.'); }} style={{ ...btn, fontSize: 13, padding: '6px 10px' }}>🎲 Nuovo labirinto</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${GW}, 1fr)`, background: '#030712', border: '2px solid #374151' }}>
        {grid.map((row, y) => row.map((isWall, x) => {
          const isPlayer = player.x === x && player.y === y;
          const monster = monsters.find(m => m.pos.x === x && m.pos.y === y);
          const object = objects.find(o => o.pos.x === x && o.pos.y === y);
          const isExit = exit.x === x && exit.y === y;
          const icon = isPlayer ? '🧙' : monster ? monster.icon : object ? object.icon : isExit ? '🚪' : '';
          return (
            <div key={`${x}-${y}`} style={{
              aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 'clamp(8px, 1.6vw, 16px)',
              background: isWall ? '#6b7280' : isPlayer ? '#713f12' : (Math.abs(x-player.x)+Math.abs(y-player.y)===1 ? '#14532d' : '#111827'),
              outline: (!isWall && Math.abs(x-player.x)+Math.abs(y-player.y)===1) ? '2px solid #22c55e' : undefined,
              outlineOffset: -2,
              boxSizing: 'border-box',
            }}>{isPlayer ? <span className="telengard-player">{icon}</span> : icon}</div>
          );
        }))}
      </div>

      <div style={{ marginTop: 10, minHeight: 22, color: '#fde68a' }}>{message}</div>
      <div style={{ fontSize: 12, color: '#9ca3af' }}>
        Posizione ({player.x}, {player.y}) · Passaggi liberi evidenziati in verde:{' '}
        {[['Nord',0,-1],['Est',1,0],['Sud',0,1],['Ovest',-1,0]].filter(([,dx,dy]) => isFloor(player.x+(dx as number), player.y+(dy as number))).map(([n]) => n).join(', ') || 'nessuno'}
      </div>

      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button style={{ ...btn, fontSize: 14 }} onClick={attack}>⚔️ Attacca (F)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={defend}>🛡️ Difendi (Q)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={drinkPotion}>🧪 Pozione (E)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={flee}>🏃 Fuggi (R)</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 56px)', gap: 6, justifyContent: 'center', marginTop: 8 }}>
        <span />
        <button style={btn} onClick={() => move(0, -1)} aria-label="Nord">⬆️</button>
        <span />
        <button style={btn} onClick={() => move(-1, 0)} aria-label="Ovest">⬅️</button>
        <button style={btn} onClick={() => move(0, 1)} aria-label="Sud">⬇️</button>
        <button style={btn} onClick={() => move(1, 0)} aria-label="Est">➡️</button>
      </div>
      <div style={{ textAlign: 'center', fontSize: 12, color: '#9ca3af', marginTop: 6 }}>
        Movimento: frecce / WASD / pulsanti · ⚔️ F · 🛡️ Q · 🧪 E · 🏃 R · i mostri appaiono a caso e si muovono a ogni turno
      </div>
    </div>
  );
}
