'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

type Pos = { x: number; y: number };
type Cell = { walls: [boolean, boolean, boolean, boolean]; visited: boolean }; // N E S W

const W = 15;
const H = 11;
const MONSTERS = ['👹', '👺', '💀', '🧌', '🐉'];
const OBJECTS = ['💰', '🗝️', '🧪', '⚔️', '🛡️'];

function generateMaze(): Cell[][] {
  const grid: Cell[][] = Array.from({ length: H }, () =>
    Array.from({ length: W }, () => ({ walls: [true, true, true, true] as [boolean, boolean, boolean, boolean], visited: false }))
  );
  const stack: Pos[] = [{ x: 0, y: 0 }];
  grid[0][0].visited = true;
  const dirs = [
    { dx: 0, dy: -1, wall: 0, opposite: 2 },
    { dx: 1, dy: 0, wall: 1, opposite: 3 },
    { dx: 0, dy: 1, wall: 2, opposite: 0 },
    { dx: -1, dy: 0, wall: 3, opposite: 1 },
  ];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = dirs.filter(d => {
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      return nx >= 0 && nx < W && ny >= 0 && ny < H && !grid[ny][nx].visited;
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(Math.random() * options.length)];
    const nx = cur.x + d.dx, ny = cur.y + d.dy;
    grid[cur.y][cur.x].walls[d.wall] = false;
    grid[ny][nx].walls[d.opposite] = false;
    grid[ny][nx].visited = true;
    stack.push({ x: nx, y: ny });
  }
  // Apri qualche passaggio extra per creare loop
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(Math.random() * (W - 1));
    const y = Math.floor(Math.random() * H);
    grid[y][x].walls[1] = false;
    grid[y][x + 1].walls[3] = false;
  }
  return grid;
}

function randomPos(exclude: Pos[]): Pos {
  for (;;) {
    const p = { x: Math.floor(Math.random() * W), y: Math.floor(Math.random() * H) };
    if (!exclude.some(e => e.x === p.x && e.y === p.y)) return p;
  }
}

export default function Maze({ onEvent }: { onEvent?: (msg: string) => void }) {
  const [seed, setSeed] = useState(0);
  const maze = useMemo(() => generateMaze(), [seed]);
  const [player, setPlayer] = useState<Pos>({ x: 0, y: 0 });
  const [hp, setHp] = useState(20);
  const [gold, setGold] = useState(0);
  const [level, setLevel] = useState(1);
  const [message, setMessage] = useState('Esplora il labirinto: frecce, WASD o pulsanti per muoverti.');
  const [monsters, setMonsters] = useState<{ pos: Pos; icon: string; hp: number }[]>([]);
  const [objects, setObjects] = useState<{ pos: Pos; icon: string }[]>([]);
  const [potions, setPotions] = useState(1);
  const [defending, setDefending] = useState(false);
  const exit = useMemo<Pos>(() => ({ x: W - 1, y: H - 1 }), []);

  // Un passaggio è libero se ALMENO una delle due celle adiacenti non ha il muro:
  // così grafica e movimento usano sempre la stessa regola.
  const hasWall = useCallback((x: number, y: number, wall: number) => {
    const dirs = [{dx:0,dy:-1,opp:2},{dx:1,dy:0,opp:3},{dx:0,dy:1,opp:0},{dx:-1,dy:0,opp:1}];
    const d = dirs[wall];
    const nx = x + d.dx, ny = y + d.dy;
    if (nx < 0 || nx >= W || ny < 0 || ny >= H) return true;
    return maze[y][x].walls[wall] && maze[ny][nx].walls[d.opp];
  }, [maze]);

  const setup = useCallback(() => {
    const start = { x: 0, y: 0 };
    const taken: Pos[] = [start, exit];
    const ms = Array.from({ length: 5 }, (_, i) => {
      const pos = randomPos(taken); taken.push(pos);
      return { pos, icon: MONSTERS[i % MONSTERS.length], hp: 6 + level * 2 };
    });
    const os = Array.from({ length: 5 }, (_, i) => {
      const pos = randomPos(taken); taken.push(pos);
      return { pos, icon: OBJECTS[i % OBJECTS.length] };
    });
    setPlayer(start);
    setMonsters(ms);
    setObjects(os);
  }, [exit, level, seed]);

  useEffect(() => { setup(); }, [setup]);

  const say = (msg: string) => { setMessage(msg); onEvent?.(msg); };

  const moveMonsters = useCallback((playerPos: Pos) => {
    setMonsters(ms => ms.map(m => {
      if (Math.random() < 0.45) return m;
      const dirs = [{dx:0,dy:-1,wall:0},{dx:1,dy:0,wall:1},{dx:0,dy:1,wall:2},{dx:-1,dy:0,wall:3}]
        .filter(d => !hasWall(m.pos.x, m.pos.y, d.wall));
      if (!dirs.length) return m;
      const d = dirs[Math.floor(Math.random()*dirs.length)];
      const next = { x: m.pos.x + d.dx, y: m.pos.y + d.dy };
      if (next.x === playerPos.x && next.y === playerPos.y) return m;
      if (ms.some(o => o !== m && o.pos.x === next.x && o.pos.y === next.y)) return m;
      return { ...m, pos: next };
    }));
  }, [maze, hasWall]);

  const attack = useCallback(() => {
    const adjacent = monsters.find(m => Math.abs(m.pos.x-player.x)+Math.abs(m.pos.y-player.y) === 1);
    if (!adjacent) { say('⚔️ Nessun mostro adiacente da attaccare. Avvicinati prima.'); return; }
    const dmg = 4 + Math.floor(Math.random()*6);
    const counter = defending ? Math.floor(Math.random()*2) : 1 + Math.floor(Math.random()*4);
    setDefending(false);
    setHp(h => Math.max(0, h-counter));
    if (adjacent.hp - dmg <= 0) {
      const loot = 10 + Math.floor(Math.random()*40);
      setGold(g=>g+loot);
      setMonsters(ms=>ms.filter(m=>m!==adjacent));
      say(`⚔️ ${adjacent.icon} ucciso con attacco! +${loot} oro, subiti ${counter} danni.`);
    } else {
      setMonsters(ms=>ms.map(m=>m===adjacent?{...m,hp:m.hp-dmg}:m));
      say(`⚔️ Attacchi ${adjacent.icon} per ${dmg} (HP mostro ${adjacent.hp-dmg}). Contrattacco: ${counter} danni.`);
    }
    moveMonsters(player);
  }, [monsters, player, defending, moveMonsters]);

  const defend = () => { setDefending(true); say('🛡️ Ti metti in difesa: il prossimo contrattacco farà meno danni.'); moveMonsters(player); };
  const drinkPotion = () => {
    if (potions<=0) { say('🧪 Nessuna pozione rimasta.'); return; }
    setPotions(p=>p-1); setHp(h=>h+10); say('🧪 Bevi una pozione: +10 HP.');
  };
  const flee = () => {
    const dirs=[{dx:0,dy:-1,wall:0},{dx:1,dy:0,wall:1},{dx:0,dy:1,wall:2},{dx:-1,dy:0,wall:3}].filter(d=>!hasWall(player.x,player.y,d.wall));
    if(!dirs.length){say('🏃 Nessuna via di fuga!');return;}
    const d=dirs[Math.floor(Math.random()*dirs.length)];
    say('🏃 Fuggi in una direzione a caso!');
    move(d.dx,d.dy,d.wall);
  };

  const move = useCallback((dx: number, dy: number, wall: number) => {
    setPlayer(prev => {
      if (hasWall(prev.x, prev.y, wall)) { say('🧱 Un muro blocca il passaggio.'); return prev; }
      const next = { x: prev.x + dx, y: prev.y + dy };
      if (next.x < 0 || next.x >= W || next.y < 0 || next.y >= H) return prev;

      const monster = monsters.find(m => m.pos.x === next.x && m.pos.y === next.y);
      if (monster) {
        const dmgToMonster = 3 + Math.floor(Math.random() * 5);
        const dmgToPlayer = 1 + Math.floor(Math.random() * 4);
        const newMonsterHp = monster.hp - dmgToMonster;
        setHp(h => Math.max(0, h - dmgToPlayer));
        if (newMonsterHp <= 0) {
          const loot = 10 + Math.floor(Math.random() * 40);
          setGold(g => g + loot);
          setMonsters(ms => ms.filter(m => m !== monster));
          say(`${monster.icon} Mostro ucciso! +${loot} oro. Hai subito ${dmgToPlayer} danni.`);
          return next;
        }
        setMonsters(ms => ms.map(m => m === monster ? { ...m, hp: newMonsterHp } : m));
        say(`${monster.icon} Colpisci il mostro per ${dmgToMonster} (HP mostro ${newMonsterHp}). Lui ti colpisce per ${dmgToPlayer}!`);
        return prev;
      }

      const object = objects.find(o => o.pos.x === next.x && o.pos.y === next.y);
      if (object) {
        setObjects(os => os.filter(o => o !== object));
        if (object.icon === '💰') { const g = 20 + Math.floor(Math.random() * 60); setGold(v => v + g); say(`💰 Tesoro trovato: +${g} oro!`); }
        else if (object.icon === '🧪') { setPotions(p=>p+1); say('🧪 Pozione raccolta! Usala con il pulsante Pozione o tasto E.'); }
        else say(`${object.icon} Oggetto raccolto!`);
        return next;
      }

      if (next.x === exit.x && next.y === exit.y) {
        say('🚪 Hai trovato l\'uscita! Nuovo livello del dungeon…');
        setLevel(l => l + 1);
        setHp(h => h + 5);
        setSeed(s => s + 1);
        return { x: 0, y: 0 };
      }

      say(`Ti muovi a (${next.x + 1}, ${next.y + 1}). I mostri si muovono…`);
      setTimeout(() => moveMonsters(next), 0);
      return next;
    });
  }, [maze, monsters, objects, exit, moveMonsters, hasWall]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') { e.preventDefault(); move(0, -1, 0); }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); move(1, 0, 1); }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); move(0, 1, 2); }
      else if (k === 'arrowleft' || k === 'a') { e.preventDefault(); move(-1, 0, 3); }
      else if (k === 'f' || k === ' ') { e.preventDefault(); attack(); }
      else if (k === 'q') defend();
      else if (k === 'e') drinkPotion();
      else if (k === 'r') flee();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, attack]);

  const btn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid #444', background: '#1f2937', color: '#fff', fontSize: 18, cursor: 'pointer', minWidth: 52 };

  return (
    <div style={{ background: '#111827', padding: 12, borderRadius: 8, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <style>{`@keyframes telengard-blink { 0%,100% { opacity: 1; transform: scale(1.15); } 50% { opacity: 0.15; transform: scale(0.9); } } .telengard-player { animation: telengard-blink 0.8s steps(1) infinite; display:inline-block; }`}</style>
        <strong>🗺️ Labirinto — Livello {level}</strong>
        <span>❤️ HP {hp} · 💰 Oro {gold} · 🧪 Pozioni {potions}{defending ? ' · 🛡️ in difesa' : ''}</span>
        <button onClick={() => { setSeed(s => s + 1); setHp(20); say('Nuovo labirinto generato.'); }} style={{ ...btn, fontSize: 13, padding: '6px 10px' }}>🎲 Nuovo labirinto</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${W}, 1fr)`, background: '#030712', border: '2px solid #374151' }}>
        {maze.map((row, y) => row.map((cell, x) => {
          const isPlayer = player.x === x && player.y === y;
          const monster = monsters.find(m => m.pos.x === x && m.pos.y === y);
          const object = objects.find(o => o.pos.x === x && o.pos.y === y);
          const isExit = exit.x === x && exit.y === y;
          const icon = isPlayer ? '🧙' : monster ? monster.icon : object ? object.icon : isExit ? '🚪' : '';
          return (
            <div key={`${x}-${y}`} style={{
              aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 'clamp(12px, 2.4vw, 22px)',
              background: isPlayer ? '#713f12' : '#111827',
              borderTop: hasWall(x, y, 0) ? '2px solid #6b7280' : '2px solid transparent',
              borderRight: hasWall(x, y, 1) ? '2px solid #6b7280' : '2px solid transparent',
              borderBottom: hasWall(x, y, 2) ? '2px solid #6b7280' : '2px solid transparent',
              borderLeft: hasWall(x, y, 3) ? '2px solid #6b7280' : '2px solid transparent',
              boxSizing: 'border-box',
            }}>{isPlayer ? <span className="telengard-player">{icon}</span> : icon}</div>
          );
        }))}
      </div>

      <div style={{ marginTop: 10, minHeight: 22, color: '#fde68a' }}>{message}</div>

      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button style={{...btn, fontSize: 14}} onClick={attack}>⚔️ Attacca (F)</button>
        <button style={{...btn, fontSize: 14}} onClick={defend}>🛡️ Difendi (Q)</button>
        <button style={{...btn, fontSize: 14}} onClick={drinkPotion}>🧪 Pozione (E)</button>
        <button style={{...btn, fontSize: 14}} onClick={flee}>🏃 Fuggi (R)</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 56px)', gap: 6, justifyContent: 'center', marginTop: 8 }}>
        <span />
        <button style={btn} onClick={() => move(0, -1, 0)} aria-label="Nord">⬆️</button>
        <span />
        <button style={btn} onClick={() => move(-1, 0, 3)} aria-label="Ovest">⬅️</button>
        <button style={btn} onClick={() => move(0, 1, 2)} aria-label="Sud">⬇️</button>
        <button style={btn} onClick={() => move(1, 0, 1)} aria-label="Est">➡️</button>
      </div>
      <div style={{ textAlign: 'center', fontSize: 12, color: '#9ca3af', marginTop: 6 }}>
        Movimento: frecce / WASD / pulsanti · ⚔️ Attacca F · 🛡️ Difendi Q · 🧪 Pozione E · 🏃 Fuggi R · a ogni tua mossa i mostri si muovono
      </div>
    </div>
  );
}
