'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Pos = { x: number; y: number };
const COLS = 80;
const ROWS = 56; // ~10 volte l'area precedente
const GW = COLS * 2 + 1;
const GH = ROWS * 2 + 1;
// I 20 tipi di mostro di Telengard, in ordine di rango crescente (manuale, sez. 5.4).
// undead = non morto (respingibile con Turn Undead), special = capacità speciale.
const MONSTER_TYPES = [
  { name: 'Gnoll', icon: '🐺', undead: false, special: '' },
  { name: 'Kobold', icon: '🦎', undead: false, special: '' },
  { name: 'Skeleton', icon: '💀', undead: true, special: '' },
  { name: 'Hobbit', icon: '🧑', undead: false, special: 'steal' },
  { name: 'Zombie', icon: '🧟', undead: true, special: '' },
  { name: 'Orc', icon: '👹', undead: false, special: '' },
  { name: 'Fighter', icon: '⚔️', undead: false, special: '' },
  { name: 'Mummy', icon: '🧻', undead: true, special: '' },
  { name: 'Elf', icon: '🧝', undead: false, special: '' },
  { name: 'Ghoul', icon: '👺', undead: true, special: 'paralyze' },
  { name: 'Dwarf', icon: '🧔', undead: false, special: '' },
  { name: 'Troll', icon: '🧌', undead: false, special: '' },
  { name: 'Wraith', icon: '👻', undead: true, special: 'drain' },
  { name: 'Ogre', icon: '👾', undead: false, special: '' },
  { name: 'Minotaur', icon: '🐂', undead: false, special: '' },
  { name: 'Giant', icon: '🦣', undead: false, special: '' },
  { name: 'Specter', icon: '🌫️', undead: true, special: 'drain' },
  { name: 'Vampire', icon: '🧛', undead: true, special: 'drainparalyze' },
  { name: 'Demon', icon: '😈', undead: false, special: 'swordwhip' },
  { name: 'Dragon', icon: '🐉', undead: false, special: 'firebreath' },
];
const OBJECTS = ['💰', '🗝️', '🧪', '⚔️', '🛡️'];
const CROWNS = [{ name: 'Corona Rossa', color: '#ef4444' }, { name: 'Corona Blu', color: '#3b82f6' }, { name: 'Corona Verde', color: '#22c55e' }, { name: 'Corona Viola', color: '#a855f7' }];

// Statistiche originali Telengard (listato BASIC Atari, DSKTEL.BAS, Dan Boris 2008):
// non esiste una tabella per razza: contano rango (1-20) e livello del mostro (ML).
// ML = INT(RND^(3/2) * (livelloDungeon*2+2) + 1)          (riga 3007)
// HP = INT(SQRT(RND) * ML * rango + 1)                     (riga 3015)
// Danno = INT((RND*8 + RND*ML*2 + 1) * DB)                 (riga 3315)
// DB/MB speciali: Demon spada 40% (MB+4, DB x3) o frusta (MB+2, DB x2);
// Dragon 30% soffio di fuoco INT(RND*20*ML+1), altrimenti MB+5, DB x2.
function telengardMonsterLevel(dungeonLevel: number): number {
  return Math.floor(Math.pow(Math.random(), 1.5) * (dungeonLevel * 2 + 2)) + 1;
}
function telengardMonsterHp(rank: number, mlevel: number): number {
  return Math.floor(Math.sqrt(Math.random()) * mlevel * rank) + 1;
}
function telengardMonsterDamage(rank: number, mlevel: number): { damage: number; fire: boolean; weapon: string } {
  if (rank === 20 && Math.random() < 0.3) {
    return { damage: Math.floor(Math.random() * 20 * mlevel) + 1, fire: true, weapon: '' };
  }
  let db = 1; let weapon = '';
  if (rank === 19) { const sword = Math.random() < 0.4; db = sword ? 3 : 2; weapon = sword ? 'spada' : 'frusta'; }
  if (rank === 20) db = 2;
  return { damage: Math.floor((Math.random() * 8 + Math.random() * mlevel * 2 + 1) * db), fire: false, weapon };
}
// Probabilità originali di drenaggio livello: Wraith 10%, Specter 20%, Vampire 30%.
// Paralisi: Ghoul 50%, Vampire 30% (righe 3330-3345).
function telengardDrainChance(rank: number): number {
  return rank === 13 ? 0.1 : rank === 17 ? 0.2 : rank === 18 ? 0.3 : 0;
}
function telengardParalyzeChance(rank: number): number {
  return rank === 10 ? 0.5 : rank === 18 ? 0.3 : 0;
}

// Labirinto a caselle: true = muro, false = pavimento.
// Grafica e movimento leggono LA STESSA casella: se vedi pavimento, ci puoi andare.
function generateMaze(): { grid: boolean[][]; doors: Set<string> } {
  // Algoritmo originale Telengard (BASIC, subroutine 10010): ogni stanza
  // ricava muri/porte nord e ovest da una formula deterministica sulle
  // coordinate. Costanti originali: la mappa è la stessa a ogni partita.
  const XO = 1.6915, YO = 1.4278, ZO = 1.2462, Z = 1;
  const grid: boolean[][] = Array.from({ length: GH }, () => Array(GW).fill(true));
  const doors = new Set<string>();
  for (let cy = 0; cy < ROWS; cy++) {
    for (let cx = 0; cx < COLS; cx++) {
      const x = cx + 1, y = cy + 1;
      const q = x * XO + y * YO + Z * ZO + x * YO + y * ZO + Z * XO + Math.sin(x * 12.9898 + y * 78.233) * 43.758; // rompe la periodicità visibile dall'alto
      let hi = Math.floor(q) & 0xff;
      if (x === 1 || x === COLS) hi |= 12;
      if (y === 1 || y === ROWS) hi |= 3;
      const north = hi & 3;        // 0,1 = aperto, 2 = porta, 3 = muro
      const west = (hi >> 2) & 3;
      grid[cy * 2 + 1][cx * 2 + 1] = false;
      if (north < 3 && cy > 0) { grid[cy * 2][cx * 2 + 1] = false; if (north === 2 && Math.random() < 0.15) doors.add(`${cx * 2 + 1},${cy * 2}`); }
      if (west < 3 && cx > 0) { grid[cy * 2 + 1][cx * 2] = false; if (west === 2 && Math.random() < 0.15) doors.add(`${cx * 2},${cy * 2 + 1}`); }
    }
  }
  // Struttura sopra la base Telengard: stanze di dimensioni varie scavate
  // nella griglia, così dall'alto ci sono zone riconoscibili per i team.
  type Room = { x: number; y: number; w: number; h: number };
  const rooms: Room[] = [];
  for (let attempt = 0; attempt < 900 && rooms.length < 90; attempt++) {
    const rw = 3 + Math.floor(Math.random() * 7);
    const rh = 3 + Math.floor(Math.random() * 5);
    const rx = 1 + Math.floor(Math.random() * (GW - rw - 2));
    const ry = 1 + Math.floor(Math.random() * (GH - rh - 2));
    if (rooms.some(r => !(rx + rw + 1 <= r.x || r.x + r.w + 1 <= rx || ry + rh + 1 <= r.y || r.y + r.h + 1 <= ry))) continue;
    rooms.push({ x: rx, y: ry, w: rw, h: rh });
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) { grid[y][x] = false; doors.delete(`${x},${y}`); }
  }
  return { grid, doors };
}

const TEAM_PREFIX = ['Artigli', 'Zanne', 'Ombre', 'Corone', 'Lame', 'Fiamme', 'Ossa', 'Venti', 'Rocce', 'Nebbie', 'Tuoni', 'Spine'];
const TEAM_SUFFIX = ['del Buio', 'di Sangue', 'del Nord', 'della Cripta', 'di Ferro', 'del Vuoto', 'della Luna', 'del Profondo', 'di Cenere', 'del Silenzio'];
// Due colori per team: uno per i muri della zona, uno per la strada.
const teamHue = new Map<string, number>();
function teamColors(team: string): { wall: string; wallDark: string; road: string } {
  // Tinte assegnate in ordine con passo aureo: team vicini nell'elenco
  // (e quindi spesso confinanti) ricevono colori molto diversi.
  if (!teamHue.has(team)) teamHue.set(team, (teamHue.size * 137.508) % 360);
  const h = teamHue.get(team)!;
  return {
    // Un solo colore per team: strada chiara, muri stessa tinta più scura
    wall: `hsl(${h}, 18%, 26%)`,
    wallDark: `hsl(${h}, 22%, 22%)`,
    road: `hsl(${h}, 16%, 30%)`,
  };
}
function teamName(): string {
  return `${TEAM_PREFIX[Math.floor(Math.random() * TEAM_PREFIX.length)]} ${TEAM_SUFFIX[Math.floor(Math.random() * TEAM_SUFFIX.length)]}`;
}


let sharedCtx: AudioContext | null = null;
function audioCtx(): AudioContext | null {
  try {
    if (!sharedCtx) sharedCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (sharedCtx.state === 'suspended') sharedCtx.resume();
    return sharedCtx;
  } catch { return null; }
}
function playTone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, when = 0) {
  try {
    const ctx = audioCtx(); if (!ctx) return;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctx.currentTime + when);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + when + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(ctx.currentTime + when); o.stop(ctx.currentTime + when + dur);
  } catch {}
}
function bellTolls() { for (let i = 0; i < 3; i++) playTone(220, 1.2, 'sine', 0.25, i * 0.9); }
function siren() { for (let i = 0; i < 6; i++) playTone(i % 2 ? 660 : 880, 0.35, 'square', 0.12, i * 0.35); }
function trumpetFanfare() { [523, 659, 784, 1047].forEach((f, i) => playTone(f, 0.45, 'sawtooth', 0.18, i * 0.22)); playTone(1047, 0.9, 'sawtooth', 0.2, 0.9); }
function battleNoise() { for (let i = 0; i < 8; i++) playTone(120 + Math.random() * 300, 0.12, 'sawtooth', 0.06, i * 0.1); }

export default function Maze({ onEvent, focusTeam, onExtinct, onReset, onTeamClick, onTeamStats }: { onEvent?: (msg: string, channel?: 'info' | 'event') => void; focusTeam?: { team: string; nonce: number } | null; onExtinct?: (list: { team: string; cause: string }[]) => void; onReset?: () => void; onTeamClick?: (team: string) => void; onTeamStats?: (stats: { team: string; id: number; icon: string; alive: number; dead: number; crowns: number }[]) => void }) {
  const [seed, setSeed] = useState(0);
  const [savedMaze, setSavedMaze] = useState<{ grid: boolean[][]; doors: string[] } | null>(null);
  const generated = useMemo(() => generateMaze(), [seed]);
  const grid = savedMaze?.grid ?? generated.grid;
  const doors = useMemo(() => new Set(savedMaze?.doors ?? Array.from(generated.doors)), [savedMaze, generated]);
  const [player, setPlayer] = useState<Pos>({ x: 1, y: 1 });
  // Il tuo team: tu sei il capo, i compagni ti seguono in fila
  const PLAYER_TEAM = 'Umani — Compagnia della Corona';
  const [companions, setCompanions] = useState<{ pos: Pos; hp: number; icon: string }[]>(() => {
    // Numero iniziale come gli altri team: 5 individui in tutto, te compreso
    const total = 5;
    const icons = ['🛡️', '🏹', '🗡️', '🔮'];
    return Array.from({ length: total - 1 }, (_, i) => ({ pos: { x: 1, y: 1 }, hp: 12 + i * 2, icon: '🧙' }));
  });
  const trailRef = useRef<Pos[]>([]);
  const companionsRef = useRef(companions);
  const updateCompanions = (next: { pos: Pos; hp: number; icon: string }[]) => {
    companionsRef.current = next;
    setCompanions(next);
  };
  const [hp, setHp] = useState(20);
  const [gold, setGold] = useState(0);
  const [level, setLevel] = useState(1);
  const [potions, setPotions] = useState(3);
  const [defending, setDefending] = useState(false);
  const [birthsDeaths, setBirthsDeathsState] = useState({ births: 0, deaths: 0 });
  const birthsDeathsRef = useRef({ births: 0, deaths: 0 });
  const setBirthsDeaths = (fn: (bd: { births: number; deaths: number }) => { births: number; deaths: number }) => { birthsDeathsRef.current = fn(birthsDeathsRef.current); setBirthsDeathsState(birthsDeathsRef.current); };
  const [message, setMessage] = useState('Esplora il labirinto: frecce, WASD o pulsanti. I mostri possono apparire a caso e si muovono.');
  type Monster = { pos: Pos; icon: string; hp: number; name: string; rank: number; mlevel: number; undead: boolean; special: string; revealed: boolean; home: Pos; group: string; team: string };
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [xp, setXp] = useState(0);
  const [charLevel, setCharLevel] = useState(1);
  const [stats, setStats] = useState(() => {
    const roll = () => 3 + Math.floor(Math.random() * 16);
    return { str: roll(), int: roll(), wis: roll(), con: roll(), dex: roll(), cha: roll() };
  });
  const statsRef = useRef<any>(stats);
  const [objects, setObjects] = useState<{ pos: Pos; icon: string; value?: number }[]>([]);
  const objectsRef = useRef<{ pos: Pos; icon: string; value?: number }[]>([]);
  const wealthRef = useRef(new Map<string, number>());
  const teamXpRef = useRef(new Map<string, number>());
  const teamLevel = (team: string) => {
    const xp = teamXpRef.current.get(team) ?? 0;
    let lvl = 1, threshold = 100;
    while (xp >= threshold) { lvl++; threshold *= 2; }
    return lvl;
  };
  // XP di team davvero assegnati (prima teamXpRef non veniva mai incrementato:
  // livello sempre 1). Ritorna il messaggio di passaggio livello, se c'è.
  const awardTeamXp = (team: string, amount: number): string | null => {
    if (amount <= 0) return null;
    const before = teamLevel(team);
    teamXpRef.current.set(team, (teamXpRef.current.get(team) ?? 0) + amount);
    const after = teamLevel(team);
    return after > before ? `🏆 #${teamId(team)} [[${team}]] raggiunge il livello team ${after} (${teamXpRef.current.get(team)} XP): +${after - 1} danni e +${after - 1} HP ai nuovi nati.` : null;
  };
  const chapterRef = useRef(1);
  const lastDominantRef = useRef<{ team: string; band: number } | null>(null);
  const storyRef = useRef<HTMLDivElement | null>(null);
  const storyValueRef = useRef<string[]>([]);
  const [story, setStory] = useState<string[]>([
    'Capitolo I — Sei sceso nelle sale di mattoni rossi in cerca della Corona di Telengard. Le razze del dungeon si contendono le zone: sfrutta le loro guerre.',
  ]);
  useEffect(() => { storyValueRef.current = story; const el = storyRef.current; if (el) el.scrollTop = el.scrollHeight; }, [story]); // ricchezza conquistata per team
  const playerHomeRef = useRef<Pos | null>(null);
  const highlightRef = useRef<{ team: string; until: number } | null>(null); // bandiera fissa della Compagnia
  const keysRef = useRef(new Map<string, number>()); // chiavi possedute per team: una si consuma a ogni porta aperta
  const openedDoorsRef = useRef(new Map<string, number>()); // porta -> turno di apertura: si richiude dopo 5 turni
  const [playerKeys, setPlayerKeys] = useState(5);
  const [extinctTeams, setExtinctTeams] = useState<{ team: string; cause: string }[]>([]);
  const extinctRef = useRef<{ team: string; cause: string }[]>([]);
  const teamDeathsRef = useRef(new Map<string, number>());
  const crownsRef = useRef<{ name: string; color: string; pos: Pos; owner: string | null }[]>([]);
  const [crowns, setCrowns] = useState<{ name: string; color: string; pos: Pos; owner: string | null }[]>([]);
  const [winner, setWinner] = useState<string | null>(null);
  const teamIdsRef = useRef(new Map<string, number>());
  const teamId = (team: string) => { if (!teamIdsRef.current.has(team)) teamIdsRef.current.set(team, teamIdsRef.current.size + 1); return teamIdsRef.current.get(team)!; };
  const lastKillerRef = useRef(new Map<string, string>());
  // Registra subito l'estinzione quando muore l'ultimo membro, con il team
  // responsabile come link [[...]]: prima si scopriva solo alla Cronaca
  // (ogni 6 turni, confrontando con la precedente), così i team estinti
  // prima della prima Cronaca o nati e morti tra due Cronache si perdevano,
  // e se l'ultimo colpo era del capo in persona il responsabile restava
  // quello di un'uccisione precedente (o la frase generica).

  const captureCrowns = (team: string, pos: Pos, home: Pos) => {
    let changed = false;
    for (const c of crownsRef.current) {
      if (c.owner !== team && c.pos.x === pos.x && c.pos.y === pos.y) {
        c.owner = team;
        c.pos = { x: home.x + (crownsRef.current.indexOf(c) % 2), y: home.y + Math.floor(crownsRef.current.indexOf(c) / 2) };
        changed = true;
        trumpetFanfare(); onEvent?.(`📣👑 ANNUNCIO SPECIALE: #${teamId(team)} [[${team}]] ha preso la ${c.name}! Ora è alla loro bandiera.`, 'event'); if (team === PLAYER_TEAM) onEvent?.(`📣👑 #${teamId(team)} [[${team}]] ha preso la ${c.name}!`, 'info');
        const owned = crownsRef.current.filter(x => x.owner === team).length;
        if (owned >= 4) { setWinner(team); onEvent?.(`🏆 #${teamId(team)} [[${team}]] ha preso tutte e 4 le corone e VINCE il dungeon!`, 'event'); }
      }
    }
    if (changed) setCrowns([...crownsRef.current]);
  };
  const recordKill = (victimTeam: string, killerTeam: string, survivors: boolean) => {
    teamDeathsRef.current.set(victimTeam, (teamDeathsRef.current.get(victimTeam) ?? 0) + 1);
    lastKillerRef.current.set(victimTeam, killerTeam);
    if (survivors || extinctRef.current.some(e => e.team === victimTeam)) return;
    const next = [...extinctRef.current, { team: victimTeam, cause: `sterminato da #${teamId(killerTeam)} [[${killerTeam}]]` }];
    extinctRef.current = next;
    setExtinctTeams(next);
    onExtinct?.(next);
  };
  const exit = useMemo<Pos>(() => ({ x: GW - 2, y: GH - 2 }), []);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pan, setPan] = useState<Pos>({ x: 0, y: 0 });
  const [blink, setBlink] = useState(true);
  const dragRef = useRef<{ sx: number; sy: number; pan: Pos; moved: boolean } | null>(null);
  // Finestra scorrevole: si disegna SOLO la porzione visibile (41x27 caselle),
  // mai l'intera mappa 161x113 su un'unica tela: niente sezioni nere scrollando.
  const CELL = 18;
  const [zoom, setZoom] = useState(1); // 0.5 = lontano, 2.5 = vicino
  const VIEW_W = Math.max(15, Math.min(81, Math.round(41 / zoom)));
  const VIEW_H = Math.max(11, Math.min(53, Math.round(27 / zoom)));
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const clampCam = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const camX = clampCam(player.x - Math.floor(VIEW_W / 2) + pan.x, GW - VIEW_W);
  const camY = clampCam(player.y - Math.floor(VIEW_H / 2) + pan.y, GH - VIEW_H);
  useEffect(() => { setPan({ x: 0, y: 0 }); }, [player]);
  useEffect(() => {
    if (!focusTeam) return;
    canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    highlightRef.current = { team: focusTeam.team, until: Date.now() + 30000 }; battleNoise();
    if (focusTeam.team === PLAYER_TEAM) {
      const home = playerHomeRef.current ?? player;
      setZoom(0.7);
      setPan({ x: home.x - player.x, y: home.y - player.y });
      say(`🎯 Mappa focalizzata su 🧙 #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]]: siete ${companionsRef.current.length + 1} in tutto, tu compreso, intorno a (${player.x}, ${player.y}).`, 'info');
      return;
    }
    const member = monstersRef.current.find(m => m.team === focusTeam.team);
    if (!member) { say(`Il team ${focusTeam.team} non esiste più nel labirinto.`, 'info'); return; }
    setZoom(0.7);
    setPan({ x: member.home.x - player.x, y: member.home.y - player.y });
    say(`🎯 Mappa focalizzata su ${member.icon} ${member.team}: zona intorno alla loro base (${member.home.x}, ${member.home.y}). Muoviti per ricentrare su di te.`, 'info');
  }, [focusTeam]);
  // Zoom con Ctrl+rotella: listener non-passivo, perché onWheel di React è
  // passivo e preventDefault viene ignorato (zoomava la pagina, non la mappa).
  // Ora che i tasti zoom non ci sono più, è l'unica via da desktop col mouse.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(z => Math.max(0.5, Math.min(2.5, z * (e.deltaY < 0 ? 1.1 : 0.9))));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);
  useEffect(() => {
    const id = setInterval(() => setBlink(b => !b), 450);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#030712';
    ctx.fillRect(0, 0, VIEW_W * CELL, VIEW_H * CELL);
    // Zona di un team: origine (casa, raggio 5) + controllo degli esploratori (raggio 2).
    // Si "timbrano" solo i rombi intorno a case e mostri nella finestra visibile:
    // niente scansione di tutti i mostri per ogni casella a ogni ridisegno.
    const claimOwner: (string | null)[] = Array(VIEW_W * VIEW_H).fill(null);
    const claimScore: number[] = Array(VIEW_W * VIEW_H).fill(Infinity);
    const stamp = (cx: number, cy: number, radius: number, team: string) => {
      for (let dy = -radius; dy <= radius; dy++) {
        const y = cy + dy; if (y < camY || y >= camY + VIEW_H) continue;
        const span = radius - Math.abs(dy);
        for (let dx = -span; dx <= span; dx++) {
          const x = cx + dx; if (x < camX || x >= camX + VIEW_W) continue;
          const score = Math.abs(dx) + Math.abs(dy) - (radius + 1);
          const i = (y - camY) * VIEW_W + (x - camX);
          if (score < claimScore[i]) { claimScore[i] = score; claimOwner[i] = team; }
        }
      }
    };
    const homesSeen = new Set<string>();
    for (const m of monsters) {
      // Solo chi può colorare la finestra visibile: con team senza tetto,
      // timbrare migliaia di mostri lontani a ogni lampeggio appesantisce tutto.
      if (!homesSeen.has(m.team)) { homesSeen.add(m.team); if (m.home.x >= camX - 5 && m.home.x < camX + VIEW_W + 5 && m.home.y >= camY - 5 && m.home.y < camY + VIEW_H + 5) stamp(m.home.x, m.home.y, 5, m.team); }
      if (m.pos.x >= camX - 2 && m.pos.x < camX + VIEW_W + 2 && m.pos.y >= camY - 2 && m.pos.y < camY + VIEW_H + 2) stamp(m.pos.x, m.pos.y, 2, m.team);
    }
    // Zona del tuo team: stessa logica a due colori, origine intorno a te
    stamp(player.x, player.y, 5, PLAYER_TEAM);
    for (const c of companions) stamp(c.pos.x, c.pos.y, 2, PLAYER_TEAM);
    const colorCache = new Map<string, ReturnType<typeof teamColors>>();
    const colorsFor = (team: string) => {
      let c = colorCache.get(team);
      if (!c) { c = teamColors(team); colorCache.set(team, c); }
      return c;
    };
    for (let vy = 0; vy < VIEW_H; vy++) {
      for (let vx = 0; vx < VIEW_W; vx++) {
        const x = camX + vx, y = camY + vy;
        const px = vx * CELL, py = vy * CELL;
        const owner = claimOwner[vy * VIEW_W + vx];
        const colors = owner ? colorsFor(owner) : null;
        if (grid[y][x]) {
          ctx.fillStyle = colors ? colors.wall : '#dc2626';
          ctx.fillRect(px, py, CELL, CELL);
          ctx.fillStyle = colors ? colors.wallDark : '#991b1b';
          ctx.fillRect(px, py + CELL / 2, CELL, CELL / 2);
          ctx.strokeStyle = 'rgba(0,0,0,0.45)';
          ctx.strokeRect(px + 0.5, py + 0.5, CELL - 1, CELL - 1);
          ctx.beginPath();
          ctx.moveTo(px, py + CELL / 2); ctx.lineTo(px + CELL, py + CELL / 2);
          ctx.moveTo(px + CELL / 2, py); ctx.lineTo(px + CELL / 2, py + CELL / 2);
          ctx.moveTo(px + CELL / 4, py + CELL / 2); ctx.lineTo(px + CELL / 4, py + CELL);
          ctx.moveTo(px + (CELL * 3) / 4, py + CELL / 2); ctx.lineTo(px + (CELL * 3) / 4, py + CELL);
          ctx.stroke();
        } else {
          ctx.fillStyle = doors.has(`${x},${y}`) ? '#451a03' : colors ? colors.road : '#0a1128';
          ctx.fillRect(px, py, CELL, CELL);
        }
      }
    }
    // Quadretti verdi trasparenti sui passaggi liberi intorno al personaggio
    for (const d of [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}]) {
      const x = player.x + d.dx, y = player.y + d.dy;
      if (x >= camX && x < camX + VIEW_W && y >= camY && y < camY + VIEW_H && !grid[y][x]) {
        ctx.fillStyle = 'rgba(34,197,94,0.25)';
        ctx.fillRect((x - camX) * CELL, (y - camY) * CELL, CELL, CELL);
        ctx.strokeStyle = 'rgba(34,197,94,0.7)';
        ctx.strokeRect((x - camX) * CELL + 1, (y - camY) * CELL + 1, CELL - 2, CELL - 2);
      }
    }
    ctx.font = '14px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawIcon = (icon: string, x: number, y: number) => {
      if (x < camX || x >= camX + VIEW_W || y < camY || y >= camY + VIEW_H) return;
      const px = (x - camX) * CELL + CELL / 2, py = (y - camY) * CELL + CELL / 2 + 1;
      // Alone scuro dietro l'icona: stacca dai colori di zona
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.95)';
      ctx.shadowBlur = 4;
      ctx.fillText(icon, px, py);
      ctx.fillText(icon, px, py);
      ctx.restore();
      ctx.fillText(icon, px, py);
    };
    for (const key of Array.from(doors)) { const [x, y] = key.split(',').map(Number);
      if (x < camX || x >= camX + VIEW_W || y < camY || y >= camY + VIEW_H) continue;
      const px = (x - camX) * CELL, py = (y - camY) * CELL;
      // Porta marroncina disegnata: battente con maniglia
      ctx.fillStyle = openedDoorsRef.current.has(key) ? '#a16207' : '#92400e';
      ctx.fillRect(px + 3, py + 1, CELL - 6, CELL - 2);
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 1;
      ctx.strokeRect(px + 3.5, py + 1.5, CELL - 7, CELL - 3);
      ctx.beginPath(); ctx.moveTo(px + CELL / 2, py + 1); ctx.lineTo(px + CELL / 2, py + CELL - 1); ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(px + CELL - 6, py + CELL / 2, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    drawIcon('🏁', exit.x, exit.y);
    for (const o of objects) drawIcon(o.icon, o.pos.x, o.pos.y);
    for (const c of crowns) {
      if (!blink && !c.owner) continue;
      if (c.pos.x < camX || c.pos.x >= camX + VIEW_W || c.pos.y < camY || c.pos.y >= camY + VIEW_H) continue;
      const px = (c.pos.x - camX) * CELL + CELL / 2, py = (c.pos.y - camY) * CELL + CELL / 2;
      ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(px, py, CELL / 2 - 1, 0, Math.PI * 2); ctx.fill();
      drawIcon('👑', c.pos.x, c.pos.y);
    }
    // Chi sta combattendo lampeggia, con le STESSE regole del turno del
    // mondo: un mostro combatte un mostro di razza diversa (non un altro
    // team della stessa razza) oppure un compagno o il capo adiacenti;
    // un compagno combatte qualunque mostro adiacente. Prima il controllo
    // guardava solo i mostri di altro team: chi combatteva te o i compagni
    // non lampeggiava, e due team della stessa razza lampeggiavano senza
    // combattere. Mappa spaziale: niente scansione di tutti i mostri per
    // ogni mostro a ogni lampeggio (popolazione senza tetto).
    const monstersAt = new Map<string, Monster[]>();
    for (const m of monsters) {
      const key = `${m.pos.x},${m.pos.y}`;
      monstersAt.set(key, [...(monstersAt.get(key) ?? []), m]);
    }
    const companionsAt = new Set(companions.map(c => `${c.pos.x},${c.pos.y}`));
    const neighbours = (pos: Pos) => [
      { x: pos.x, y: pos.y - 1 }, { x: pos.x + 1, y: pos.y },
      { x: pos.x, y: pos.y + 1 }, { x: pos.x - 1, y: pos.y },
    ];
    const monsterFighting = (m: Monster) => neighbours(m.pos).some(p =>
      (p.x === player.x && p.y === player.y) ||
      companionsAt.has(`${p.x},${p.y}`) ||
      (monstersAt.get(`${p.x},${p.y}`) ?? []).some(o => o.group !== m.group));
    const companionFighting = (pos: Pos) => neighbours(pos).some(p => monstersAt.has(`${p.x},${p.y}`));
    const hl = highlightRef.current && Date.now() < highlightRef.current.until ? highlightRef.current.team : null;
    for (const m of monsters) {
      if (monsterFighting(m) && !blink) continue;
      drawIcon(m.icon, m.pos.x, m.pos.y);
      if (hl === m.team && blink) {
        const px = (m.pos.x - camX) * CELL + CELL / 2, py = (m.pos.y - camY) * CELL + CELL / 2;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, CELL / 2 - 1, 0, Math.PI * 2); ctx.stroke();
      }
    }
    for (const c of companions) {
      if (companionFighting(c.pos) && !blink) continue;
      drawIcon(c.icon, c.pos.x, c.pos.y);
      if (hl === PLAYER_TEAM && blink) {
        const px = (c.pos.x - camX) * CELL + CELL / 2, py = (c.pos.y - camY) * CELL + CELL / 2;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, CELL / 2 - 1, 0, Math.PI * 2); ctx.stroke();
      }
    }
    if (blink && hp > 0) drawIcon('🧙', player.x, player.y);
    { const px = (player.x - camX) * CELL + CELL / 2, py = (player.y - camY) * CELL + CELL / 2;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, CELL / 2 - 1, 0, Math.PI * 2); ctx.stroke(); }
    // Bandiera sul centro della base di ciascun team, piccola in un angolo
    // e disegnata per ultima: resta visibile anche se un membro (o tu, per
    // la Compagnia, la cui base sei tu) sta sulla casella, invece di
    // sparire sotto l'icona e ricomparire a ogni lampeggio.
    {
      const homes = new Map<string, Pos>();
      for (const m of monsters) if (!homes.has(m.team)) homes.set(m.team, m.home);
      const drawFlag = (x: number, y: number, team: string) => {
        if (x < camX || x >= camX + VIEW_W || y < camY || y >= camY + VIEW_H) return;
        const px = (x - camX) * CELL, py = (y - camY) * CELL;
        // Bandiera disegnata: asta bianca e vessillo col colore del team
        // (stessa tinta della zona), così ogni team ha la sua bandiera.
        const hue = teamColors(team).wall.match(/hsl\((\d+(?:\.\d+)?)/)?.[1] ?? '0';
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px + 2, py + 1); ctx.lineTo(px + 2, py + CELL - 1); ctx.stroke();
        ctx.fillStyle = `hsl(${hue}, 85%, 55%)`;
        ctx.beginPath(); ctx.moveTo(px + 2, py + 1); ctx.lineTo(px + CELL - 1, py + CELL / 2 - 1); ctx.lineTo(px + 2, py + CELL - 3); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.75; ctx.stroke();
      };
      for (const [team, home] of Array.from(homes.entries())) drawFlag(home.x, home.y, team);
      drawFlag(playerHomeRef.current?.x ?? player.x, playerHomeRef.current?.y ?? player.y, PLAYER_TEAM);
    }
    for (const c of crowns.filter(c => c.owner)) {
      if (c.pos.x < camX || c.pos.x >= camX + VIEW_W || c.pos.y < camY || c.pos.y >= camY + VIEW_H) continue;
      const px = (c.pos.x - camX) * CELL + CELL / 2, py = (c.pos.y - camY) * CELL + CELL / 2;
      ctx.strokeStyle = c.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, CELL / 2 - 1, 0, Math.PI * 2); ctx.stroke();
      drawIcon('👑', c.pos.x, c.pos.y);
    }
  }, [grid, doors, monsters, player, objects, crowns, exit, camX, camY, blink, VIEW_W, VIEW_H, companions]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.moved) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = camX + Math.floor(((e.clientX - rect.left) / rect.width) * VIEW_W);
    const y = camY + Math.floor(((e.clientY - rect.top) / rect.height) * VIEW_H);
    // Tu prima dei compagni: all'inizio e a ogni nuovo livello i compagni
    // ripartono sulla tua casella, e cliccandoti rispondeva un compagno.
    if (x === player.x && y === player.y) {
      const stacked = companions.filter(cc => cc.pos.x === x && cc.pos.y === y).length;
      say(`🧙 Sei tu, capo della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] · HP: ${hp} · Livello: ${charLevel} · Oro: ${gold}${stacked ? ` · Con te sulla casella: ${stacked} compagno/i` : ''}`, 'info');
      return;
    }
    const cs = companions.filter(cc => cc.pos.x === x && cc.pos.y === y);
    if (cs.length) {
      say(cs.length === 1
        ? `🧙 Razza: Umani · Team: #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] · HP: ${cs[0].hp} · Posizione (${x}, ${y})`
        : `🧙 ${cs.length} compagni della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] sulla casella (${x}, ${y}) · HP: ${cs.map(cc => cc.hp).join(', ')}`, 'info');
      return;
    }
    const ms = monsters.filter(mm => mm.pos.x === x && mm.pos.y === y);
    if (ms.length) {
      const m = ms[0];
      say(`${m.icon} Razza: ${m.name} · Livello: ${m.mlevel} · Team: #${teamId(m.team)} [[${m.team}]] · HP: ${m.hp}${m.undead ? ' · non morto' : ''}${ms.length > 1 ? ` · Altri ${ms.length - 1} sulla stessa casella` : ''}`, 'info');
      return;
    }
    // Bandiera cliccabile: dice di quale team è la base e quanti sono.
    const base = monsters.find(mm => mm.home.x === x && mm.home.y === y);
    if (base) {
      const count = monsters.filter(mm => mm.team === base.team).length;
      say(`🚩 Base di ${base.icon} #${teamId(base.team)} [[${base.team}]] · ${count} individui · Centro base (${x}, ${y})`, 'info');
    }
  };

  const isFloor = useCallback((x: number, y: number) =>
    x >= 0 && x < GW && y >= 0 && y < GH && !grid[y][x], [grid]);

  const randomFloor = useCallback((exclude: Pos[]): Pos => {
    for (;;) {
      const p = { x: 1 + Math.floor(Math.random() * (GW - 2)), y: 1 + Math.floor(Math.random() * (GH - 2)) };
      if (isFloor(p.x, p.y) && !exclude.some(e => e.x === p.x && e.y === p.y)) return p;
    }
  }, [isFloor]);

  // Caselle raggiungibili dal personaggio SENZA aprire porte: le chiavi
  // devono stare qui, altrimenti finiscono chiuse dentro le stanze.
  const reachableWithoutDoors = useCallback((): Pos[] => {
    const seen = new Set<string>(['1,1']);
    const queue: Pos[] = [{ x: 1, y: 1 }];
    const out: Pos[] = [];
    while (queue.length) {
      const cur = queue.pop()!;
      out.push(cur);
      for (const d of [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}]) {
        const nx = cur.x + d.dx, ny = cur.y + d.dy;
        const key = `${nx},${ny}`;
        if (!seen.has(key) && isFloor(nx, ny) && !doors.has(key)) {
          seen.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    return out;
  }, [isFloor, doors]);

  // Nuovo livello: oggetti sparsi, NESSUN mostro garantito.
  const generatedSeedRef = useRef<number | null>(null);
  useEffect(() => {
    if (generatedSeedRef.current === seed) return;
    generatedSeedRef.current = seed;
    const taken: Pos[] = [{ x: 1, y: 1 }, exit];
    const os: { pos: Pos; icon: string; value?: number }[] = OBJECTS.map(icon => { const pos = randomFloor(taken); taken.push(pos); return { pos, icon }; });
    // Oro e tesori sparsi nel labirinto: mucchi d'oro e gemme da conquistare
    for (let i = 0; i < 420; i++) {
      const pos = randomFloor(taken); taken.push(pos);
      os.push({ pos, icon: '💰', value: 10 + Math.floor(Math.random() * 40) });
    }
    for (let i = 0; i < 140; i++) {
      const pos = randomFloor(taken); taken.push(pos);
      os.push({ pos, icon: '💎', value: 50 + Math.floor(Math.random() * 100) });
    }
    {
      // Chiavi solo in zone raggiungibili senza porte, sparse e visibili
      const reachableAll = reachableWithoutDoors().filter(pos => !taken.some(e => e.x === pos.x && e.y === pos.y));
      // Chiavi distribuite: una per quadrante a rotazione, lontane tra loro
      const quadrants = [0, 1, 2, 3].map(q => reachableAll.filter(pos =>
        (pos.x < GW / 2 ? 0 : 1) + (pos.y < GH / 2 ? 0 : 2) === q));
      const reachable: Pos[] = [];
      for (let i = 0; reachable.length < reachableAll.length; i++) {
        for (const q of quadrants) if (q[i]) reachable.push(q[i]);
        if (i > reachableAll.length) break;
      }
      for (let i = 0; i < 300 && reachable.length; i++) {
        const idx = Math.floor(Math.random() * reachable.length);
        const pos = reachable.splice(idx, 1)[0];
        taken.push(pos);
        os.push({ pos, icon: '🗝️' });
      }
    }
    objectsRef.current = os;
    setObjects(os);
    crownsRef.current = CROWNS.map(c => { const pos = randomFloor(taken); taken.push(pos); return { ...c, pos, owner: null }; });
    setCrowns(crownsRef.current); setWinner(null);
    wealthRef.current = new Map();
    keysRef.current = new Map();
    openedDoorsRef.current = new Map();
    setPlayerKeys(5); keysRef.current.set(PLAYER_TEAM, 5);
    // Gruppi di mostri per tipo, ognuno con la sua zona da presidiare
    const groups: Monster[] = [];
    // Un gruppo per ogni razza Telengard + gruppi extra (anche stessa razza) finché c'è spazio
    const groupRanks: number[] = Array.from({ length: 20 }, (_, i) => i + 1);
    for (let extra = 0; extra < 14; extra++) groupRanks.push(1 + Math.floor(Math.random() * 20));
    for (const rank of groupRanks) {
      const type = MONSTER_TYPES[rank - 1];
      const home = randomFloor([...taken, ...groups.map(m => m.home)]);
      const team = `${type.name} — ${teamName()}`;
      const size = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < size; i++) {
        const pos = randomFloor([...taken, ...groups.map(m => m.pos)]);
        // membri vicino alla zona del gruppo, se possibile
        const near = Math.abs(pos.x - home.x) + Math.abs(pos.y - home.y) <= 14 ? pos : home;
        const mlevel = telengardMonsterLevel(level);
        groups.push({
          pos: near, icon: type.icon, name: type.name, rank, mlevel,
          hp: telengardMonsterHp(rank, mlevel),
          undead: type.undead, special: type.special, revealed: true, home, group: type.name, team,
        });
      }
    }
    setMonsters(groups);
    // La Compagnia appare in un posto casuale, come gli altri team
    const spawn = randomFloor([exit, ...groups.map(m => m.pos)]);
    setPlayer(spawn);
    playerHomeRef.current = spawn;
    updateCompanions(Array.from({ length: 4 }, () => ({ pos: spawn, hp: 12, icon: '🧙' })));
    // I compagni superstiti scendono con te: ripartono dalla tua casella,
    // non restano nelle coordinate del labirinto precedente (magari in un muro).
    trailRef.current = [];
  }, [seed, exit, randomFloor]); // niente level: il cambio livello dungeon non deve rigenerare il mondo

  // Sopra la mappa va solo la prima riga: un elenco team intero lì
  // schiaccerebbe la pagina; il testo completo va nella sua finestra.
  const say = (msg: string, channel: 'info' | 'event' = 'event', quiet = false) => { if (!quiet) setMessage(msg.split('\n')[0].replace(/\[\[(.+?)\]\]/g, '$1')); onEvent?.(msg, channel); };

  // A ogni turno: i mostri si muovono a caso; con probabilità ~35% ne appare uno nuovo (max 6), nascosto finché non lo scopri.
  const monsterTurn = useCallback((playerPos: Pos, current: Monster[]) => {
    let next = current.map(m => {
      if (Math.random() < 0.4) return m;
      const dirs = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]
        // Porte chiuse bloccano anche qui: le apre solo il turno del mondo, consumando una chiave del team.
        .filter(d => isFloor(m.pos.x + d.dx, m.pos.y + d.dy) && (!doors.has(`${m.pos.x + d.dx},${m.pos.y + d.dy}`) || openedDoorsRef.current.has(`${m.pos.x + d.dx},${m.pos.y + d.dy}`)));
      if (!dirs.length) return m;
      const d = dirs[Math.floor(Math.random() * dirs.length)];
      const pos = { x: m.pos.x + d.dx, y: m.pos.y + d.dy };
      if (pos.x === playerPos.x && pos.y === playerPos.y) return m;
      return { ...m, pos };
    });
    if (next.length < 6 && Math.random() < 0.35) {
      const pos = randomFloor([playerPos, exit, ...next.map(m => m.pos)]);
      // Tipo scelto con rango pesato verso il basso ai primi livelli, come in Telengard
      const maxRank = Math.min(20, 4 + level * 3);
      const rank = 1 + Math.floor(Math.pow(Math.random(), 1.6) * maxRank);
      const type = MONSTER_TYPES[rank - 1];
      const mlevel = telengardMonsterLevel(level);
      const hp = telengardMonsterHp(rank, mlevel);
      next = [...next, { pos, icon: type.icon, hp, name: type.name, rank, mlevel, undead: type.undead, special: type.special, revealed: true, home: pos, group: type.name, team: `${type.name} — ${teamName()}` }];
      // Nessun avviso a priori: lo scopri solo avvicinandoti
      say(`${type.icon} Un ${type.name} entra nel labirinto!`);
    }
    next = next.map(m => {
      const dist = Math.abs(m.pos.x - playerPos.x) + Math.abs(m.pos.y - playerPos.y);
      if (!m.revealed && dist <= 2) {
        say(`${m.icon} Scopri un ${m.name} di livello ${m.mlevel}${m.undead ? ' (non morto)' : ''}!`);
        return { ...m, revealed: true };
      }
      return m;
    });
    setMonsters(next);
    return next;
  }, [isFloor, randomFloor, exit, level, doors]);

  // Turno del mondo ogni 5 secondi: i gruppi presidiano la loro zona,
  // esplorano i dintorni e combattono mostri di razza diversa.
  const worldTurnRef = useRef(0);
  const playerRef = useRef(player);
  const goldRef = useRef(gold); useEffect(() => { goldRef.current = gold; }, [gold]);
  // Valori correnti per il salvataggio automatico: l'intervallo è creato una
  // volta sola, senza questi ref salverebbe labirinto/HP/livello/XP della
  // prima schermata (dopo Nuovo labirinto, ricaricando tornava il vecchio).
  const saveRef = useRef({ grid, doors, hp, level, xp, potions, playerKeys });
  useEffect(() => { saveRef.current = { grid, doors, hp, level, xp, potions, playerKeys }; });
  const charLevelRef = useRef(charLevel); useEffect(() => { charLevelRef.current = charLevel; }, [charLevel]);
  useEffect(() => { playerRef.current = player; }, [player]);
  useEffect(() => {
    const alive = new Map<string, number>();
    for (const m of monsters) alive.set(m.team, (alive.get(m.team) ?? 0) + 1);
    alive.set(PLAYER_TEAM, companions.length + 1);
    for (const team of teamDeathsRef.current.keys()) if (!alive.has(team)) alive.set(team, 0);
    const iconOf = (team: string) => team === PLAYER_TEAM ? '🧙' : (monsters.find(m => m.team === team)?.icon ?? MONSTER_TYPES.find(t => t.name === team.split(' — ')[0])?.icon ?? '👾');
    const stats = Array.from(alive.entries()).map(([team, a]) => ({ team, id: teamId(team), icon: iconOf(team), alive: a, dead: team === PLAYER_TEAM ? Math.max(birthsDeaths.deaths, 4 + birthsDeaths.births - companions.length) : (teamDeathsRef.current.get(team) ?? 0), crowns: crownsRef.current.filter(c => c.owner === team).length }));
    onTeamStats?.(stats);
  }, [monsters, companions, birthsDeaths, crowns]);
  useEffect(() => { statsRef.current = stats; }, [stats]);
  useEffect(() => { if (hp <= 0) siren(); }, [hp]);
  useEffect(() => { const unlock = () => audioCtx(); window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock); return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); }; }, []);
  const monstersRef = useRef<Monster[]>([]);
  const restoredRef = useRef(false);
  const lastActionRef = useRef(Date.now());
  useEffect(() => { const touch = () => { lastActionRef.current = Date.now(); }; window.addEventListener('pointerdown', touch); window.addEventListener('keydown', touch); return () => { window.removeEventListener('pointerdown', touch); window.removeEventListener('keydown', touch); }; }, []);
  // Salvataggio automatico: su mobile Chrome la scheda può essere ricaricata
  // in background; senza salvataggio la partita ripartiva da capo.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('telengard2-save');
      if (raw) {
        const s = JSON.parse(raw);
        if (s.grid && s.doors) {
          setSavedMaze({ grid: s.grid, doors: s.doors });
          if (s.player) { setPlayer(s.player); playerHomeRef.current = s.playerHome ?? s.player; }
          if (s.companions) updateCompanions(s.companions);
          if (s.stats) { setStats(s.stats); statsRef.current = s.stats; }
          if (s.birthsDeaths) { birthsDeathsRef.current = s.birthsDeaths; setBirthsDeathsState(s.birthsDeaths); }
          if (typeof s.hp === 'number') setHp(s.hp);
          if (typeof s.gold === 'number') { setGold(s.gold); goldRef.current = s.gold; }
          if (typeof s.level === 'number') setLevel(s.level);
          if (typeof s.xp === 'number') setXp(s.xp);
          if (typeof s.charLevel === 'number') setCharLevel(s.charLevel);
          if (typeof s.potions === 'number') setPotions(s.potions);
          if (typeof s.playerKeys === 'number') { setPlayerKeys(s.playerKeys); keysRef.current.set(PLAYER_TEAM, s.playerKeys); }
          if (s.monsters) { monstersRef.current = s.monsters; setMonsters(s.monsters); }
          if (s.objects) { objectsRef.current = s.objects; setObjects(s.objects); }
          if (s.teamXp) teamXpRef.current = new Map(Object.entries(s.teamXp));
          if (Array.isArray(s.extinctTeams)) { extinctRef.current = s.extinctTeams; setExtinctTeams(s.extinctTeams); onExtinct?.(s.extinctTeams); }
          if (s.lastKiller) lastKillerRef.current = new Map(Object.entries(s.lastKiller));
          if (s.teamDeaths) teamDeathsRef.current = new Map(Object.entries(s.teamDeaths));
          if (s.teamIds) teamIdsRef.current = new Map(Object.entries(s.teamIds));
          if (Array.isArray(s.story) && s.story.length) setStory(s.story);
          if (typeof s.chapter === 'number') chapterRef.current = s.chapter;
          if (typeof s.era === 'number') { eraRef.current = s.era; setEra(s.era); }
          if (s.lastDominant) lastDominantRef.current = s.lastDominant;
          setMessage('💾 Partita ripresa da dove l\'avevi lasciata.');
        }
      }
    } catch {}
    restoredRef.current = true;
    const id = setInterval(() => {
      try {
        const cur = saveRef.current;
        localStorage.setItem('telengard2-save', JSON.stringify({
          grid: cur.grid, doors: Array.from(cur.doors), player: playerRef.current,
          companions: companionsRef.current, playerHome: playerHomeRef.current, birthsDeaths: birthsDeathsRef.current, stats: statsRef.current, hp: cur.hp, gold: goldRef.current,
          level: cur.level, xp: cur.xp, charLevel: charLevelRef.current, potions: cur.potions, playerKeys: cur.playerKeys, monsters: monstersRef.current, objects: objectsRef.current,
          teamXp: Object.fromEntries(teamXpRef.current), extinctTeams: extinctRef.current,
          lastKiller: Object.fromEntries(lastKillerRef.current), teamDeaths: Object.fromEntries(teamDeathsRef.current), teamIds: Object.fromEntries(teamIdsRef.current), story: storyValueRef.current,
          chapter: chapterRef.current, era: eraRef.current, lastDominant: lastDominantRef.current,
        }));
      } catch {}
    }, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { monstersRef.current = monsters; }, [monsters]);
  const lastFleeRef = useRef(new Map<string, number>());
  const chronicleRef = useRef(new Map<string, number>()); // potenza precedente per team
  const eraRef = useRef(0);
  const [era, setEra] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return; // standby: mondo in pausa se la finestra non è vista
      if (Date.now() - lastActionRef.current > 120000) return; // pausa dopo 2 minuti senza azioni
      worldTurnRef.current += 1;
      const turn = worldTurnRef.current;
      // Porte aperte con chiave: dopo 5 turni si richiudono
      for (const [doorKey, openedTurn] of Array.from(openedDoorsRef.current.entries())) {
        if (turn - openedTurn >= 5) openedDoorsRef.current.delete(doorKey);
      }
      {
        const events: string[] = [];
        const births: string[] = [];
        let ms = monstersRef.current.map(m => ({ ...m }));
        // Attrazione vera, non a distanza di Manhattan: prima un tesoro o un
        // rivale oltre un muro attirava lo stesso, e il mostro oscillava
        // contro il muro senza mai raggiungerlo. Ora le distanze sono quelle
        // del percorso (BFS limitata al raggio di attrazione, porte chiuse
        // percorribili solo se il team ha una chiave o la porta è aperta):
        // ciò che non è raggiungibile non attira e non spaventa.
        const passableFor = (team: string, x: number, y: number) =>
          isFloor(x, y) && ((keysRef.current.get(team) ?? 2) > 0 || openedDoorsRef.current.has(`${x},${y}`) || !doors.has(`${x},${y}`));
        const distanceField = (target: Pos, maxDepth: number, team: string) => {
          const field = new Map<string, number>([[`${target.x},${target.y}`, 0]]);
          let frontier: Pos[] = [target];
          for (let d = 1; d <= maxDepth && frontier.length; d++) {
            const next: Pos[] = [];
            for (const c of frontier) {
              for (const dir of [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]) {
                const nx = c.x + dir.dx, ny = c.y + dir.dy, key = `${nx},${ny}`;
                if (field.has(key) || !passableFor(team, nx, ny)) continue;
                field.set(key, d);
                next.push({ x: nx, y: ny });
              }
            }
            frontier = next;
          }
          return field;
        };
        const attractionFields = (pos: Pos, team: string, rivalPositions: Pos[]) => {
          const manhattan = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
          let treasureField: Map<string, number> | null = null; let bestTreasure = Infinity;
          const treasures = objectsRef.current
            .filter(o => o.value && manhattan(o.pos, pos) <= 10)
            .sort((a, b) => manhattan(a.pos, pos) - manhattan(b.pos, pos)).slice(0, 5);
          for (const t of treasures) {
            const field = distanceField(t.pos, 11, team);
            const d = field.get(`${pos.x},${pos.y}`);
            if (d !== undefined && d <= 10 && d < bestTreasure) { bestTreasure = d; treasureField = field; }
          }
          let rivalField: Map<string, number> | null = null; let bestRival = Infinity;
          const rivals = rivalPositions
            .filter(r => manhattan(r, pos) <= 7)
            .sort((a, b) => manhattan(a, pos) - manhattan(b, pos)).slice(0, 5);
          for (const r of rivals) {
            const field = distanceField(r, 8, team);
            const d = field.get(`${pos.x},${pos.y}`);
            if (d !== undefined && d <= 7 && d < bestRival) { bestRival = d; rivalField = field; }
          }
          let crownField: Map<string, number> | null = null; let bestCrown = Infinity;
          for (const c of crownsRef.current.filter(c => c.owner !== team)) {
            const field = distanceField(c.pos, 31, team);
            const d = field.get(`${pos.x},${pos.y}`);
            if (d !== undefined && d <= 30 && d < bestCrown) { bestCrown = d; crownField = field; }
          }
          return { treasureField, rivalField, crownField };
        };
        const attractionScore = (fields: ReturnType<typeof attractionFields>, nx: number, ny: number, stronger: boolean, fleeingTeam: boolean) => {
          let score = 0;
          if (fields.treasureField) score += (fields.treasureField.get(`${nx},${ny}`) ?? 11) * 1.5;
          if (fields.crownField) score += (fields.crownField.get(`${nx},${ny}`) ?? 31) * 3;
          if (fields.rivalField) {
            const d = fields.rivalField.get(`${nx},${ny}`) ?? 8;
            score += stronger && !fleeingTeam ? d * 1.2 : -d * 1.5;
          }
          return score;
        };
        // Stato dei team: chi sta per essere sconfitto fugge in altre zone
        const teams = new Map<string, Monster[]>();
        for (const m of ms) teams.set(m.team, [...(teams.get(m.team) ?? []), m]);
        const fleeing = new Set<string>();
        for (const [team, members] of Array.from(teams.entries())) {
          const alive = members.filter(m => m.hp > 0);
          const enemiesNear = ms.filter(o => o.team !== team && o.hp > 0 &&
            alive.some(m => Math.abs(o.pos.x - m.pos.x) + Math.abs(o.pos.y - m.pos.y) <= 4));
          const weak = alive.length <= 2 || alive.reduce((s, m) => s + m.hp, 0) / Math.max(1, alive.length) < 5;
          if (weak && enemiesNear.length > alive.length && turn - (lastFleeRef.current.get(team) ?? -99) > 6) {
            fleeing.add(team);
            lastFleeRef.current.set(team, turn);
            // Nuova zona: pavimento vero, il più lontano possibile dai nemici vicini
            let refuge = alive[0].home; let bestDist = -1;
            for (let tries = 0; tries < 24; tries++) {
              const cand = randomFloor([playerRef.current, exit]);
              const d = Math.min(...enemiesNear.map(o => Math.abs(o.pos.x - cand.x) + Math.abs(o.pos.y - cand.y)));
              if (d > bestDist) { bestDist = d; refuge = cand; }
            }
            for (const m of alive) m.home = refuge;
            events.push(`🏃 Il team #${teamId(team)} [[${team}]] rischia la sconfitta e fugge verso una nuova zona!`);
          }
        }
        for (const m of ms) {
          if (m.hp <= 0) continue;
          // Nemico di razza diversa adiacente? Combatti.
          const enemy = ms.find(o => o !== m && o.hp > 0 && o.group !== m.group &&
            Math.abs(o.pos.x - m.pos.x) + Math.abs(o.pos.y - m.pos.y) === 1);
          if (enemy && !fleeing.has(m.team)) {
            const dmg = telengardMonsterDamage(m.rank, m.mlevel).damage + (teamLevel(m.team) - 1);
            enemy.hp -= dmg;
            if (enemy.hp <= 0) { recordKill(enemy.team, m.team, ms.some(o => o !== enemy && o.team === enemy.team && o.hp > 0)); const up = awardTeamXp(m.team, enemy.mlevel * enemy.rank * 10); if (up) events.push(up); }
            const significant = enemy.hp <= 0 || m.rank >= 12 || enemy.rank >= 12 || dmg >= 8;
            if (significant) {
              events.push(enemy.hp <= 0
                ? `🏆 Combattimento significativo: ${m.icon} ${m.name} (#${teamId(m.team)} [[${m.team}]]) uccide ${enemy.icon} ${enemy.name} (#${teamId(enemy.team)} [[${enemy.team}]]) nella lotta per il territorio!`
                : `⚔️ Combattimento significativo: ${m.icon} ${m.name} (#${teamId(m.team)} [[${m.team}]]) colpisce ${enemy.icon} ${enemy.name} (#${teamId(enemy.team)} [[${enemy.team}]]) per ${dmg}!`);
            }
            continue;
          }
          // Movimento: se fuori zona rientra, altrimenti pattuglia/esplora intorno a casa
          const distHome = Math.abs(m.pos.x - m.home.x) + Math.abs(m.pos.y - m.home.y);
          // Forza LOCALE, non dell'intero team sparso nel labirinto: prima un
          // mostro solo e debole caricava gruppi rivali perché i compagni
          // lontani gonfiavano la sua forza, e la repulsione non scattava mai.
          const rivals = ms.filter(o => o.team !== m.team && o.hp > 0 &&
            Math.abs(o.pos.x - m.pos.x) + Math.abs(o.pos.y - m.pos.y) <= 7);
          const myStrength = ms.filter(o => o.team === m.team && o.hp > 0 &&
            Math.abs(o.pos.x - m.pos.x) + Math.abs(o.pos.y - m.pos.y) <= 7)
            .reduce((sum, o) => sum + o.hp + o.rank, 0);
          const rivalStrength = rivals.reduce((sum, o) => sum + o.hp + o.rank, 0);
          const fields = attractionFields(m.pos, m.team, rivals.map(o => o.pos));
          const dirs = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }]
            .filter(d => passableFor(m.team, m.pos.x + d.dx, m.pos.y + d.dy))
            .map(d => {
              const nx = m.pos.x + d.dx, ny = m.pos.y + d.dy;
              const score = Math.abs(nx - m.home.x) + Math.abs(ny - m.home.y)
                + attractionScore(fields, nx, ny, myStrength >= rivalStrength, fleeing.has(m.team));
              return { ...d, score };
            });
          if (!dirs.length) continue;
          let choice;
          if (distHome > 8 || fleeing.has(m.team)) {
            dirs.sort((a, b) => a.score - b.score);
            choice = dirs[0];
          } else if (Math.random() < 0.75) {
            dirs.sort((a, b) => a.score - b.score);
            choice = Math.random() < 0.65 ? dirs[0] : dirs[Math.floor(Math.random() * dirs.length)];
          } else {
            continue; // resta di guardia
          }
          const pos = { x: m.pos.x + choice.dx, y: m.pos.y + choice.dy };
          if (pos.x === playerRef.current.x && pos.y === playerRef.current.y) continue;
          if (ms.some(o => o !== m && o.hp > 0 && o.pos.x === pos.x && o.pos.y === pos.y)) continue;
          if (doors.has(`${pos.x},${pos.y}`) && !openedDoorsRef.current.has(`${pos.x},${pos.y}`)) {
            keysRef.current.set(m.team, Math.max(0, (keysRef.current.get(m.team) ?? 2) - 1));
            openedDoorsRef.current.set(`${pos.x},${pos.y}`, worldTurnRef.current);
            setMessage(`🚪 #${teamId(m.team)} ${m.team} apre una porta con una chiave (ne restano ${keysRef.current.get(m.team)}).`);
            { const up = awardTeamXp(m.team, 5); if (up) events.push(up); }
          }
          m.pos = pos;
        }
        for (const m of ms) if (m.hp > 0) captureCrowns(m.team, m.pos, m.home);
        captureCrowns(PLAYER_TEAM, playerRef.current, playerHomeRef.current ?? playerRef.current);
        for (const c of companionsRef.current) captureCrowns(PLAYER_TEAM, c.pos, playerHomeRef.current ?? playerRef.current);
        // Conquista di ricchezza: chi passa su oro/gemme lo porta al suo team
        {
          const remaining: typeof objectsRef.current = [];
          for (const o of objectsRef.current) {
            const keyCollector = o.icon === '🗝️' ? ms.find(m => m.hp > 0 && m.pos.x === o.pos.x && m.pos.y === o.pos.y) : undefined;
            if (keyCollector) {
              keysRef.current.set(keyCollector.team, (keysRef.current.get(keyCollector.team) ?? 2) + 1);
              events.push(`🗝️ #${teamId(keyCollector.team)} [[${keyCollector.team}]] ha preso una chiave (ora ne ha ${keysRef.current.get(keyCollector.team)}): ogni suo individuo può aprire una porta, poi la chiave si consuma.`);
              continue;
            }
            const collector = o.value ? ms.find(m => m.hp > 0 && m.pos.x === o.pos.x && m.pos.y === o.pos.y) : undefined;
            if (collector && o.value) {
              wealthRef.current.set(collector.team, (wealthRef.current.get(collector.team) ?? 0) + o.value);
              { const up = awardTeamXp(collector.team, o.value); if (up) events.push(up); }
              if (o.value >= 50) events.push(`💎 #${teamId(collector.team)} [[${collector.team}]] conquista una gemma da ${o.value} oro! Ricchezza del team: ${wealthRef.current.get(collector.team)}.`);
              // Nuova vena altrove: senza ricambio i 115 tesori finiscono e la corsa alla ricchezza si spegne.
              if (ms.filter(m => m.hp > 0).length <= 260) {
                const pos = randomFloor([playerRef.current, exit, ...remaining.map(r => r.pos)]);
                remaining.push({ pos, icon: o.icon, value: o.icon === '💎' ? 50 + Math.floor(Math.random() * 100) : 10 + Math.floor(Math.random() * 40) });
              }
            } else remaining.push(o);
          }
          if (remaining.length !== objectsRef.current.length) { objectsRef.current = remaining; setObjects(remaining); }
        }
        ms = ms.filter(m => m.hp > 0);
        // Se i mostri crescono troppo, riduci i tesori in mappa: meno ricchezza, riproduzione più lenta
        if (ms.filter(m => m.hp > 0).length > 260) {
          const treasures = objectsRef.current.filter(o => o.value);
          if (treasures.length > 120) {
            // Taglio sparso sulla mappa, non i primi 120 dell'elenco (che
            // lasciava intere zone senza vene e altre intatte).
            const keep = new Set([...treasures].sort(() => Math.random() - 0.5).slice(0, 120));
            objectsRef.current = objectsRef.current.filter(o => !o.value || keep.has(o));
            setObjects([...objectsRef.current]);
            events.push(`⚖️ La popolazione del dungeon è cresciuta troppo (${ms.filter(m => m.hp > 0).length} mostri): le vene d'oro si assottigliano, la riproduzione rallenta.`);
          }
        }
        if (turn % 5 === 0) {
          // Nuove chiavi riappaiono nel labirinto, come i tesori
          // Ricambio come i tesori, senza crescita infinita: si rifornisce
          // fino a ~90 chiavi in mappa, mai sopra porte o altri oggetti.
          const keysInMap = objectsRef.current.filter(o => o.icon === '🗝️').length;
          const reachable = reachableWithoutDoors()
            .filter(pos => !objectsRef.current.some(o => o.pos.x === pos.x && o.pos.y === pos.y));
          for (let i = 0; i < Math.min(1, Math.max(0, 300 - keysInMap)) && reachable.length; i++) {
            const idx = Math.floor(Math.random() * reachable.length);
            objectsRef.current.push({ pos: reachable.splice(idx, 1)[0], icon: '🗝️' });
          }
          setObjects([...objectsRef.current]);
          const byTeam = new Map<string, Monster[]>();
          for (const m of ms) byTeam.set(m.team, [...(byTeam.get(m.team) ?? []), m]);
          for (const [team, members] of Array.from(byTeam.entries())) {
            const guardians = members.filter(m => Math.abs(m.pos.x - m.home.x) + Math.abs(m.pos.y - m.home.y) <= 6);
            if (guardians.length >= 2 && !fleeing.has(team)) {
              // Più ricchezza conquistata = più nascite, nessun limite massimo
              const wealth = wealthRef.current.get(team) ?? 0;
              // Freno demografico vero: sopra ~260 mostri niente nascita
              // gratuita, si nasce solo spendendo ricchezza (80 oro a testa).
              // Senza questo, ridurre i tesori non rallentava nulla: ogni
              // team faceva comunque +1 gratis ogni 5 turni, senza tetto.
              const overpopulated = ms.length > 260;
              const newborns = overpopulated ? Math.floor(wealth / 80) : 1 + Math.floor(wealth / 80);
              const parent = guardians[0];
              let born = 0;
              const occupied = new Set(ms.map(o => `${o.pos.x},${o.pos.y}`));
              for (let n = 0; n < newborns; n++) {
                // Anelli sempre più larghi intorno alla base: con ricchezza alta
                // le 8 caselle adiacenti troncavano le nascite in silenzio.
                let spot: Pos | undefined;
                for (let r = 1; r <= 6 && !spot; r++) {
                  for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                    const cand = { x: parent.home.x + dx, y: parent.home.y + dy };
                    if (isFloor(cand.x, cand.y) && !occupied.has(`${cand.x},${cand.y}`)) { spot = cand; break; }
                  }
                }
                if (!spot) break;
                occupied.add(`${spot.x},${spot.y}`);
                // HP dalla formula del tipo, non dal genitore: altrimenti ogni generazione si indebolisce del 30%.
                ms.push({ ...parent, pos: spot, hp: telengardMonsterHp(parent.rank, parent.mlevel) + (teamLevel(team) - 1) });
                born++;
              }
              if (born) {
                wealthRef.current.set(team, Math.max(0, wealth - (overpopulated ? born : born - 1) * 80));
                births.push(born > 1 ? `${team} (+${born}, ricchezza ${wealth})` : team);
              }
            }
          }
        }
        monstersRef.current = ms;
        setMonsters([...ms]); // nuova copia: statistiche sempre aggiornate
        if (false && births.length) events.push(`🐣 Riproduzione: ${births.length} team generano nuovi membri (${births.slice(0, 4).join('; ')}${births.length > 4 ? '; …' : ''}).`);
        for (const e of events) say(e, 'event', true);

        // 📜 Cronaca storica: ogni 6 turni (30 secondi) il racconto del mondo
        if (turn % 6 === 0 && ms.length) {
          eraRef.current += 1; setEra(eraRef.current);
          const dungeonLevel = Math.min(10, 1 + Math.floor(eraRef.current / 5));
          setLevel(prev => { if (dungeonLevel > prev) say(`⬇️ Il dungeon scende al livello ${dungeonLevel}: i nuovi mostri saranno più forti!`); return Math.max(prev, dungeonLevel); });
          const byTeam = new Map<string, Monster[]>();
          for (const m of ms) byTeam.set(m.team, [...(byTeam.get(m.team) ?? []), m]);
          const standings = Array.from(byTeam.entries()).map(([team, members]) => ({
            team,
            race: members[0].name,
            icon: members[0].icon,
            count: members.length,
            power: members.reduce((s, m) => s + m.rank * 2 + m.hp, 0),
            avgHp: members.reduce((s, m) => s + m.hp, 0) / members.length,
          })).sort((a, b) => b.power - a.power);
          const prev = chronicleRef.current;
          const rising = standings.filter(s => prev.has(s.team) && s.power > (prev.get(s.team) ?? 0) * 1.15)
            .sort((a, b) => b.power - a.power)[0];
          const falling = standings.filter(s => prev.has(s.team) && s.power < (prev.get(s.team) ?? 0) * 0.85)
            .sort((a, b) => a.power - b.power)[0];
          const extinct = Array.from(prev.keys()).filter(team => !byTeam.has(team));
          if (extinct.length) {
            const known = new Set(extinctRef.current.map(e => e.team));
            const next = [...extinctRef.current, ...extinct.filter(team => !known.has(team))
              .map(team => ({ team, cause: lastKillerRef.current.get(team) ? `sterminato da #${teamId(lastKillerRef.current.get(team)!)} [[${lastKillerRef.current.get(team)}]]` : 'sterminato nei combattimenti per il territorio' }))];
            if (next.length !== extinctRef.current.length) {
              extinctRef.current = next;
              setExtinctTeams(next);
              onExtinct?.(next);
            }
          }
          const top = standings[0];
          const second = standings[1];
          const struggling = standings.filter(s => s.count <= 2 || s.avgHp < 5).slice(-2);
          const lines: string[] = [];
          lines.push(`📜 Cronaca del dungeon — Era ${eraRef.current}. Nel labirinto vivono ${ms.length} mostri in ${standings.length} team, e le zone colorate raccontano chi comanda.`);
          lines.push(`A prevalere sono ${top.icon} #${teamId(top.team)} [[${top.team}]] (ricchezza conquistata: ${wealthRef.current.get(top.team) ?? 0} oro): ${top.count} ${top.race} tengono la zona più forte del dungeon${second ? `, seguiti da ${second.icon} #${teamId(second.team)} [[${second.team}]] (${second.count} individui)` : ''}. Chi attraversa i loro territori lo fa a proprio rischio.`);
          if (rising) lines.push(`In ascesa ${rising.icon} #${teamId(rising.team)} [[${rising.team}]]: nascite e vittorie ne hanno accresciuto la forza, e gli esploratori spingono i confini sempre più lontano dalla base.`);
          if (falling) lines.push(`In declino ${falling.icon} #${teamId(falling.team)} [[${falling.team}]]: le perdite si fanno sentire e la zona si restringe; se i nemici premono ancora, potrebbe essere costretto a fuggire.`);
          if (struggling.length) lines.push(`In difficoltà ${struggling.map(s => `${s.icon} #${teamId(s.team)} [[${s.team}]] (${s.count} rimasti)`).join(' e ')}: pochi, feriti, aggrappati alla loro zona.`);
          if (extinct.length) lines.push(`☠️ Scomparsi dalla storia: ${extinct.join('; ')}. Le loro zone, ormai senza padroni, saranno contese dai vicini.`);
          const party = companionsRef.current.length + 1;
          lines.push(party > 1
            ? `E poi ci siete voi: 🧙 #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] conta ${party} individui, capo compreso, in marcia tra le zone contese.`
            : `E poi ci sei tu, solo: 🧙 #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] è ridotta al suo capo, in cerca di compagni.`);
          if (!rising && !falling && !extinct.length) lines.push('È una tregua armata: ogni team presidia la sua zona, gli esploratori si osservano ai confini e nessuno osa ancora la guerra aperta.');
          say(lines.join('\n'));
          const totalPower = standings.reduce((s, x) => s + x.power, 0) || 1;
          const share = top.power / totalPower;
          // Nuovo capitolo solo se cambia il dominante o la dominanza sale di
          // fascia (18%, 27%, 36%...): prima, con la stessa dominanza, ne
          // nasceva uno ogni 30 secondi con numero = era+1 (salti e spam).
          const band = Math.floor(share / 0.05);
          if (share > 0.08 && (!lastDominantRef.current || lastDominantRef.current.team !== top.team || band > lastDominantRef.current.band)) {
            chapterRef.current += 1;
            lastDominantRef.current = { team: top.team, band };
            const chapter = `Capitolo ${chapterRef.current} — ${top.icon} #${teamId(top.team)} [[${top.team}]] domina il dungeon con ${top.count} ${top.race} (${Math.round(share * 100)}% della forza totale, livello team ${teamLevel(top.team)}): le altre razze si ritirano nelle loro zone. ${(() => { const owners = crownsRef.current.filter(c => c.owner); if (!owners.length) return 'Le quattro corone attendono ancora chi le raccolga.'; const counts = new Map<string, number>(); for (const c of owners) counts.set(c.owner!, (counts.get(c.owner!) ?? 0) + 1); const best = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]; return `A guidare la corsa alle corone è #${teamId(best[0])} [[${best[0]}]] con ${best[1]} ${best[1] === 1 ? 'corona' : 'corone'} su 4.`; })()} Ogni impero crea i suoi nemici.`;
            setStory(prev => [...prev.slice(-19), chapter]);
          } else if (share <= 0.06) {
            lastDominantRef.current = null; // dominanza finita: se torna, sarà un nuovo capitolo
          }
          chronicleRef.current = new Map(standings.map(s => [s.team, s.power]));
        }

        // 👥 Demografia del tuo team e combattimento dei compagni.
        // Calcolato fuori dall'updater di stato: niente effetti collaterali
        // (messaggi, oro) dentro setCompanions, che React può rieseguire.
        {
          let next = companionsRef.current.map(c => ({ ...c }));
          let partyKilled = false;
          // Anche il capo combatte automaticamente, come gli altri:
          // se un mostro è adiacente, lo colpisce a ogni turno del mondo.
          // Non da morto (HP 0 = gioco finito) e non attraverso una porta
          // chiusa su cui il mostro sta fermo: saveRef tiene gli HP correnti
          // per questo intervallo, che non ha `hp` tra le dipendenze.
          {
            const enemy = saveRef.current.hp > 0
              ? ms.find(m => m.hp > 0 && Math.abs(m.pos.x - playerRef.current.x) + Math.abs(m.pos.y - playerRef.current.y) === 1
                  && !(doors.has(`${m.pos.x},${m.pos.y}`) && !openedDoorsRef.current.has(`${m.pos.x},${m.pos.y}`)))
              : undefined;
            if (enemy) {
              const dmg = Math.max(1, Math.floor(Math.random() * 8) + 1);
              enemy.hp -= dmg;
              say(`⚔️ Combatti automaticamente ${enemy.icon} ${enemy.name} (#${teamId(enemy.team)} [[${enemy.team}]]): infliggi ${dmg} danni.`, 'info', true);
              if (enemy.hp <= 0) { recordKill(enemy.team, PLAYER_TEAM, ms.some(o => o !== enemy && o.team === enemy.team && o.hp > 0)); partyKilled = true; say(`🛡️ Hai ucciso ${enemy.icon} ${enemy.name}!`, 'info', true); const up = awardTeamXp(PLAYER_TEAM, enemy.mlevel * enemy.rank * 10); if (up) say(up, 'info', true); }
            }
          }
          for (const c of next) {
            const enemy = ms.find(m => m.hp > 0 && Math.abs(m.pos.x - c.pos.x) + Math.abs(m.pos.y - c.pos.y) === 1);
            if (enemy) {
              const dmg = 2 + Math.floor(Math.random() * 5);
              enemy.hp -= dmg;
              c.hp -= Math.max(0, Math.floor(Math.random() * 3));
              say(`⚔️ Un compagno della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] combatte ${enemy.icon} ${enemy.name} (#${teamId(enemy.team)} [[${enemy.team}]]): infligge ${dmg} danni.`, 'info', true);
              if (enemy.hp <= 0) { recordKill(enemy.team, PLAYER_TEAM, ms.some(o => o !== enemy && o.team === enemy.team && o.hp > 0)); partyKilled = true; say(`🛡️ Un compagno della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] uccide ${enemy.icon} ${enemy.name}!`, 'info', true); const up = awardTeamXp(PLAYER_TEAM, enemy.mlevel * enemy.rank * 10); if (up) say(up, 'info', true); }
            }
          }
          if (partyKilled) {
            // Via subito i cadaveri: niente mostri morti in mappa fino al turno dopo,
            // né compagni che "uccidono" due volte lo stesso nemico.
            ms = ms.filter(m => m.hp > 0);
            monstersRef.current = ms;
            setMonsters([...ms]); // nuova copia: statistiche sempre aggiornate
          }
          // Compagnia con le STESSE regole degli altri team: attrazione dai
          // tesori raggiungibili entro 10 caselle e attrazione/repulsione
          // verso i rivali entro 7, secondo la forza locale. Prima i compagni
          // si muovevano a caso (i seguaci) o pattugliavano la zona di origine
          // (1,1) senza cercare nulla, e raccoglievano solo per caso; i seguaci
          // inoltre uscivano dal turno prima della raccolta, quindi un tesoro
          // sotto i loro piedi restava lì.
          {
            const followers = Math.max(1, Math.floor((next.length + 1) / 3));
            next.forEach((c, i) => {
              if (c.hp <= 0) return;
              const follower = i < followers;
              // La zona della Compagnia è intorno al capo, non all'origine
              // (1,1): chi ti segue esplora entro 5 caselle, gli altri
              // presidiano entro 14. Prima i non-seguaci restavano a (1,1),
              // così lontano dalla partenza i guardiani entro 14 caselle
              // da te erano meno di 2 e la Compagnia non si riproduceva mai.
              const home = playerRef.current;
              const distHome = Math.abs(c.pos.x - home.x) + Math.abs(c.pos.y - home.y);
              const rivals = ms.filter(m => m.hp > 0 &&
                Math.abs(m.pos.x - c.pos.x) + Math.abs(m.pos.y - c.pos.y) <= 7);
              const myStrength = next.filter(o => o.hp > 0 &&
                Math.abs(o.pos.x - c.pos.x) + Math.abs(o.pos.y - c.pos.y) <= 7)
                .reduce((sum, o) => sum + o.hp + 8, 0)
                + (Math.abs(playerRef.current.x - c.pos.x) + Math.abs(playerRef.current.y - c.pos.y) <= 7 ? 20 : 0);
              const rivalStrength = rivals.reduce((sum, o) => sum + o.hp + o.rank, 0);
              const fields = attractionFields(c.pos, PLAYER_TEAM, rivals.map(o => o.pos));
              const dirs = [{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0}]
                .filter(d => {
                  const nx = c.pos.x + d.dx, ny = c.pos.y + d.dy;
                  return passableFor(PLAYER_TEAM, nx, ny)
                    && (follower
                      ? Math.abs(nx - playerRef.current.x) + Math.abs(ny - playerRef.current.y) <= 5
                      : true)
                    && !(nx === playerRef.current.x && ny === playerRef.current.y)
                    && !ms.some(m => m.hp > 0 && m.pos.x === nx && m.pos.y === ny)
                    && !next.some(o => o !== c && o.hp > 0 && o.pos.x === nx && o.pos.y === ny);
                })
                .map(d => {
                  const nx = c.pos.x + d.dx, ny = c.pos.y + d.dy;
                  const score = (follower ? Math.abs(nx - home.x) + Math.abs(ny - home.y) : 0)
                    + attractionScore(fields, nx, ny, myStrength >= rivalStrength, false);
                  return { ...d, score };
                });
              // Stesse probabilità dei mostri: fuori zona rientro sicuro,
              // altrimenti mossa nel 75% dei turni (80% per i seguaci) e
              // passo migliore nel 65% dei casi, esplorazione nel resto.
              // Niente return anticipati: anche chi resta di guardia o è
              // circondato raccoglie chiave/tesoro sotto i piedi, come i mostri.
              if (dirs.length) {
                let choice;
                if (!follower && distHome > 10) {
                  dirs.sort((a, b) => a.score - b.score);
                  choice = dirs[0];
                } else if (Math.random() < (follower ? 0.8 : 0.75)) {
                  dirs.sort((a, b) => a.score - b.score);
                  choice = Math.random() < 0.65 ? dirs[0] : dirs[Math.floor(Math.random() * dirs.length)];
                }
                if (choice) c.pos = { x: c.pos.x + choice.dx, y: c.pos.y + choice.dy };
              }
              if (doors.has(`${c.pos.x},${c.pos.y}`) && !openedDoorsRef.current.has(`${c.pos.x},${c.pos.y}`)) {
                keysRef.current.set(PLAYER_TEAM, Math.max(0, (keysRef.current.get(PLAYER_TEAM) ?? 2) - 1));
                setPlayerKeys(keysRef.current.get(PLAYER_TEAM) ?? 2);
                openedDoorsRef.current.set(`${c.pos.x},${c.pos.y}`, worldTurnRef.current);
                say(`🚪 Un compagno apre una porta con una chiave (ne restano ${keysRef.current.get(PLAYER_TEAM)}).`, 'info');
              }
              const key = objectsRef.current.find(o => o.icon === '🗝️' && o.pos.x === c.pos.x && o.pos.y === c.pos.y);
              if (key) {
                keysRef.current.set(PLAYER_TEAM, (keysRef.current.get(PLAYER_TEAM) ?? 2) + 1); setPlayerKeys(keysRef.current.get(PLAYER_TEAM) ?? 2);
                objectsRef.current = objectsRef.current.filter(o => o !== key); setObjects(objectsRef.current);
                say(`🗝️ Un compagno ha preso una chiave (ora ne avete ${keysRef.current.get(PLAYER_TEAM)}): ogni individuo della Compagnia può aprire una porta, poi la chiave si consuma.`, 'info');
              }
              const treasure = objectsRef.current.find(o => o.value && o.pos.x === c.pos.x && o.pos.y === c.pos.y);
              if (treasure?.value) {
                // Ricambio solo se la popolazione non è oltre il freno,
                // come per i team mostri: altrimenti le vene non si assottigliano mai.
                const respawn = ms.length <= 260
                  ? [{ pos: randomFloor([playerRef.current, exit, ...objectsRef.current.map(o => o.pos)]), icon: treasure.icon, value: treasure.icon === '💎' ? 50 + Math.floor(Math.random() * 100) : 10 + Math.floor(Math.random() * 40) }]
                  : [];
                objectsRef.current = [...objectsRef.current.filter(o => o !== treasure), ...respawn];
                setObjects(objectsRef.current);
                goldRef.current += treasure.value;
                setGold(g => g + treasure.value!);
                { const up = awardTeamXp(PLAYER_TEAM, treasure.value); if (up) say(up, 'info', true); }
                if (treasure.value >= 50) say(`💎 Un compagno della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] conquista una gemma da ${treasure.value} oro!`, 'info', true);
              }
            });
          }
          const fallen = next.filter(c => c.hp <= 0);
          if (fallen.length) { setBirthsDeaths(bd => ({ ...bd, deaths: bd.deaths + fallen.length })); say(`💀 ${fallen.length} compagno/i della #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] è caduto in battaglia.`, 'info', true); }
          next = next.filter(c => c.hp > 0);
          // Riproduzione come gli altri team: ogni 5 turni, se almeno 2 compagni
          // presidiano la zona intorno a te, nasce un nuovo individuo.
          if (turn % 5 === 0) {
            const home = playerHomeRef.current ?? playerRef.current;
            const guardians = next.filter(c => Math.abs(c.pos.x - home.x) + Math.abs(c.pos.y - home.y) <= 14);
            if (guardians.length >= 2) {
              // Freno demografico come gli altri team: sopra 260 mostri niente nascita gratuita
              const overcrowded = monstersRef.current.filter(m => m.hp > 0).length > 260;
              const newborns = overcrowded ? Math.floor(goldRef.current / 80) : 1 + Math.floor(goldRef.current / 80);
              for (let n = 0; n < newborns; n++) {
                // Sparsi intorno a te, tutti 🧙 come te, non impilati sulla tua casella.
                const ring = [{dx:0,dy:1},{dx:1,dy:0},{dx:0,dy:-1},{dx:-1,dy:0},{dx:1,dy:1},{dx:-1,dy:1},{dx:1,dy:-1},{dx:-1,dy:-1}];
                const d = ring[n % ring.length];
                const cand = { x: home.x + d.dx * (1 + Math.floor(n / ring.length)), y: home.y + d.dy * (1 + Math.floor(n / ring.length)) };
                next.push({ pos: isFloor(cand.x, cand.y) ? cand : home, hp: 12 + charLevelRef.current * 2, icon: '🧙' });
              }
              // Sopra il freno ogni nascita si paga 80, come i team mostri:
              // prima con 80-159 oro nasceva 1 compagno gratis ogni 5 turni
              // senza scalare nulla. Sotto il freno la prima è gratuita.
              const paidBirths = overcrowded ? newborns : Math.max(0, newborns - 1);
              if (paidBirths > 0) { goldRef.current -= paidBirths * 80; setGold(g => Math.max(0, g - paidBirths * 80)); }
              if (newborns > 0) setBirthsDeaths(bd => ({ ...bd, births: bd.births + newborns }));
              if (newborns > 0) say(`🐣 La Compagnia si riproduce: ${newborns} ${newborns === 1 ? 'nuovo compagno' : 'nuovi compagni'}, ora siete ${next.length + 1} in tutto.`, 'info', true);
            } else if (next.length === 0) {
              next.push({ pos: playerRef.current, hp: 14, icon: '🧙' });
              say(`👥 Un avventuriero solitario si unisce alla #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]].`, 'info', true);
            }
          }
          updateCompanions(next);
        }
      }
    }, 10000);
    return () => clearInterval(id);
    // Niente `player` nelle dipendenze: muoversi non deve azzerare il timer del mondo.
  }, [isFloor, randomFloor, exit]);

  const followPlayer = useCallback((next: Pos) => {
    trailRef.current = [player, ...trailRef.current].slice(0, 24);
    // Solo alcuni ti seguono, in base alla demografia: 1 ogni 3 individui del team.
    // Gli altri restano a presidiare/esplorare la zona come gli altri team.
    const followers = Math.max(1, Math.floor((companionsRef.current.length + 1) / 3));
    // In fila vera: il primo compagno occupa la casella che hai appena
    // lasciato, il secondo quella prima ancora, e così via.
    updateCompanions(companionsRef.current.map((c, i) => i < followers ? {
      ...c,
      pos: Math.random() < 0.5 ? (trailRef.current[Math.min(i, trailRef.current.length - 1)] ?? player) : c.pos,
    } : c));
    setPlayer(next);
  }, [player]);

  const move = useCallback((dx: number, dy: number) => {
    if (hp <= 0) { setMessage('💀 Sei morto: puoi solo guardare il mondo o premere 🎲 Nuovo labirinto.'); return; }
    const next = { x: player.x + dx, y: player.y + dy };
    if (!isFloor(next.x, next.y)) { say('🧱 Un muro blocca il passaggio.'); return; }
    if (doors.has(`${next.x},${next.y}`) && !openedDoorsRef.current.has(`${next.x},${next.y}`)) {
      if ((keysRef.current.get(PLAYER_TEAM) ?? 2) <= 0) {
        setMessage('🚪 Porta chiusa! Serve una chiave 🗝️.');
        return;
      }
      keysRef.current.set(PLAYER_TEAM, (keysRef.current.get(PLAYER_TEAM) ?? 2) - 1);
      setPlayerKeys(keysRef.current.get(PLAYER_TEAM) ?? 2);
      openedDoorsRef.current.set(`${next.x},${next.y}`, worldTurnRef.current);
      setMessage(`🗝️ Apri la porta: la chiave si consuma (ne restano ${keysRef.current.get(PLAYER_TEAM)}).`);
      { const up = awardTeamXp(PLAYER_TEAM, 5); if (up) say(up, 'info'); }
    }

    const monster = monsters.find(m => m.pos.x === next.x && m.pos.y === next.y);
    if (monster) {
      const dmg = Math.max(1, Math.floor(Math.random() * 8) + 1 + Math.floor((stats.str - 10) / 3));
      const attack = telengardMonsterDamage(monster.rank, monster.mlevel);
      let counter = attack.damage;
      if (attack.fire) say('🔥 Il DRAGON soffia fuoco!');
      if (attack.weapon) say(`😈 Il Demon usa la sua ${attack.weapon}!`);
      if (defending) counter = Math.floor(counter / 2);
      if (Math.random() < telengardDrainChance(monster.rank)) { setXp(x => Math.floor(x / 2)); say('🌑 Ti drena un livello! Esperienza dimezzata.'); }
      if (Math.random() < telengardParalyzeChance(monster.rank)) { counter += telengardMonsterDamage(monster.rank, monster.mlevel).damage; say('🥶 Sei paralizzato: il mostro colpisce ancora!'); }
      if (monster.special === 'steal' && Math.random() < 0.2) { setGold(g => Math.max(0, g - 15)); say('🪙 Ti ha rubato 15 oro!'); }
      setDefending(false);
      setHp(h => Math.max(0, h - counter));
      if (monster.hp - dmg <= 0) {
        recordKill(monster.team, PLAYER_TEAM, monsters.some(m => m !== monster && m.team === monster.team && m.hp > 0));
        const loot = Math.floor(Math.random() * 20 * monster.rank);
        const gainedXp = monster.mlevel * monster.rank * 10; // formula Telengard: livello × rango × 10
        setGold(g => g + loot);
        setXp(x => {
          const total = x + gainedXp;
          const newLevel = 1 + Math.floor(Math.sqrt(total / 100));
          if (newLevel > charLevel) { setCharLevel(newLevel); setHp(h => h + 6); }
          return total;
        });
        const rest = monsters.filter(m => m !== monster);
        say(`${monster.icon} ${monster.name} (liv. ${monster.mlevel}) ucciso! +${gainedXp} XP, +${loot} oro, subiti ${counter} danni.`, 'info');
        { const up = awardTeamXp(PLAYER_TEAM, gainedXp); if (up) say(up, 'info'); }
        followPlayer(next);
        monsterTurn(next, rest);
      } else {
        const updated = monsters.map(m => m === monster ? { ...m, hp: m.hp - dmg } : m);
        say(`${monster.icon} Colpisci ${monster.name} per ${dmg} (HP mostro ${monster.hp - dmg}). Contrattacco: ${counter} danni.`, 'info');
        monsterTurn(player, updated);
      }
      return;
    }

    const object = objects.find(o => o.pos.x === next.x && o.pos.y === next.y);
    if (object) {
      objectsRef.current = objectsRef.current.filter(o => o !== object);
      if (object.value && monsters.length <= 260) { // nuova vena altrove, salvo freno demografico attivo
        const pos = randomFloor([next, exit, ...objectsRef.current.map(o => o.pos)]);
        objectsRef.current = [...objectsRef.current, { pos, icon: object.icon, value: object.icon === '💎' ? 50 + Math.floor(Math.random() * 100) : 10 + Math.floor(Math.random() * 40) }];
      }
      setObjects(objectsRef.current);
      if (object.icon === '💰' || object.icon === '💎') { const g = object.value ?? 30; setGold(v => v + g); goldRef.current += g; say(`${object.icon} Tesoro conquistato: +${g} oro! La ricchezza fa crescere la Compagnia.`, 'info'); const up = awardTeamXp(PLAYER_TEAM, g); if (up) say(up, 'info'); }
      else if (object.icon === '🗝️') { keysRef.current.set(PLAYER_TEAM, (keysRef.current.get(PLAYER_TEAM) ?? 2) + 1); setPlayerKeys(keysRef.current.get(PLAYER_TEAM) ?? 2); say(`🗝️ Chiave presa (ora ne avete ${keysRef.current.get(PLAYER_TEAM)})! Ogni individuo della Compagnia può aprire una porta, poi la chiave si consuma.`, 'info'); }
      else if (object.icon === '🧪') { setPotions(p => p + 1); say('🧪 Pozione raccolta! Usala con Pozione (E).'); }
      else say(`${object.icon} Oggetto raccolto!`);
    } else if (next.x === exit.x && next.y === exit.y) {
      say('🚪 Uscita trovata! Nuovo livello del dungeon…');
      setLevel(l => l + 1);
      setHp(h => h + 5);
      setSeed(s => s + 1);
      return;
    } else if (doors.has(`${next.x},${next.y}`)) {
      say('🚪 Apri una porta ed entri…');
    } else {
      setMessage('Ti muovi nel labirinto…');
    }
    followPlayer(next);
    monsterTurn(next, monsters);
  }, [player, monsters, objects, exit, isFloor, defending, monsterTurn, randomFloor]);

  const attack = useCallback(() => {
    const adjacent = monsters.find(m => Math.abs(m.pos.x - player.x) + Math.abs(m.pos.y - player.y) === 1);
    if (!adjacent) { say('⚔️ Nessun mostro adiacente. Avvicinati prima.'); return; }
    move(adjacent.pos.x - player.x, adjacent.pos.y - player.y);
  }, [monsters, player, move]);

  const listTeams = useCallback(() => {
    const byTeam = new Map<string, Monster[]>();
    for (const m of monsters) byTeam.set(m.team, [...(byTeam.get(m.team) ?? []), m]);
    const rows = Array.from(byTeam.entries())
      .map(([team, members]) => ({ team, race: members[0].name, icon: members[0].icon, count: members.length, power: members.length * 10 + teamLevel(team) * 15 + members[0].rank * 5 + (teamXpRef.current.get(team) ?? 0) / 50 }))
      .sort((a, b) => a.power - b.power);
    // Un unico blocco: l'elenco arriva intero nella finestra informazioni,
    // senza 30+ messaggi separati che fanno saltare lo scroll riga per riga.
    say([
      `📋 Team nel labirinto (${rows.length + 1} team, ${monsters.length} mostri + la tua Compagnia) — aggiornato ora, premi di nuovo Elenco per rinfrescare:`,
      ...rows.map(r => `${r.icon} #${teamId(r.team)} [[${r.team}]] — razza ${r.race}, ${r.count} individui · 👑 ${crownsRef.current.filter(c => c.owner === r.team).length}/4 corone · livello team ${teamLevel(r.team)} (${teamXpRef.current.get(r.team) ?? 0} XP)`),
      `🧙 #${teamId(PLAYER_TEAM)} [[${PLAYER_TEAM}]] — razza Umani, ${companions.length + 1} individui (tu sei il capo) · 👑 ${crownsRef.current.filter(c => c.owner === PLAYER_TEAM).length}/4 corone · livello team ${teamLevel(PLAYER_TEAM)} (${teamXpRef.current.get(PLAYER_TEAM) ?? 0} XP)`, 
    ].join('\n'), 'info');
  }, [monsters, companions]);

  const defend = () => { setDefending(true); say('🛡️ In difesa: il prossimo contrattacco farà meno danni.'); monsterTurn(player, monsters); };
  const drinkPotion = () => {
    if (potions <= 0) { say('🧪 Nessuna pozione rimasta.'); return; }
    if (hp >= 20) { say('🧪 HP già al massimo: pozione non consumata.'); return; }
    setPotions(p => p - 1); setHp(h => Math.min(20, h + 10)); say('🧪 Pozione bevuta: +10 HP.');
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
      else if (k === 'l') listTeams();
      else if (k === '+' || k === '=') setZoom(z => Math.min(2.5, z * 1.15));
      else if (k === '-' || k === '_') setZoom(z => Math.max(0.5, z * 0.87));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const btn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid #444', background: '#1f2937', color: '#fff', fontSize: 13, cursor: 'pointer', minWidth: 52 };

  return (
    <div style={{ background: '#111827', padding: 12, borderRadius: 8, marginBottom: 16 }}>
      <style>{`@keyframes telengard-blink { 0%,100% { opacity: 1; transform: scale(1.15); } 50% { opacity: 0.15; transform: scale(0.9); } } .telengard-player { animation: telengard-blink 0.8s steps(1) infinite; display:inline-block; }`}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
        <strong>🗺️ Labirinto — Livello {level}</strong>{winner && <div style={{ background: '#14532d', border: '2px solid #22c55e', borderRadius: 6, padding: 10, marginTop: 8, fontSize: 16, fontWeight: 700, color: '#bbf7d0' }}>🏆 #{teamId(winner)} {winner} ha preso tutte e 4 le corone e VINCE il dungeon!</div>}
      </div>
      {/* Statistiche del mondo SOPRA quelle del tuo team, su righe separate:
          nella stessa riga flex si mescolavano e su schermo stretto l'ordine cambiava. */}
      <div style={{ fontSize: 13, color: '#93c5fd', marginBottom: 14 }}>🌍 Mondo · Popolazione {monsters.length + companions.length + 1} · Team {new Set(monsters.map(m => m.team)).size + 1} · Mostri {monsters.length}</div>
      <div style={{ fontSize: 13, marginBottom: 8 }}>👥 Compagnia {companions.length + 1} (🐣{birthsDeaths.births}/💀{Math.max(birthsDeaths.deaths, 4 + birthsDeaths.births - companions.length)}) · 🏆 Liv. team {teamLevel(PLAYER_TEAM)} ({teamXpRef.current.get(PLAYER_TEAM) ?? 0} XP) · ⭐ Liv. {charLevel} ({xp} XP) · 👑 {crowns.filter(c => c.owner === PLAYER_TEAM).length}/4 · 💰 Oro {gold} · 🧪 {potions}{` · 🔑 ${playerKeys}`}{defending ? ' · 🛡️' : ''}</div>
      <div style={{ textAlign: 'center', fontSize: 12, color: '#9ca3af', marginBottom: 8 }}>
        ❤️ HP {hp} · STR {stats.str} · INT {stats.int} · WIS {stats.wis} · CON {stats.con} · DEX {stats.dex} · CHA {stats.cha} · Movimento frecce/WASD · ⚔️ F · 🛡️ Q · 🧪 E · 🏃 R
      </div>

      {(() => {
        return (<div ref={storyRef} style={{ background: '#1c1917', border: '1px solid #7f1d1d', borderRadius: 6, padding: '8px 10px', marginBottom: 8, fontSize: 13, color: '#fde68a', minHeight: 72, maxHeight: 140, overflowY: 'auto', lineHeight: '18px' }}>{story.map((s, idx) => <div key={idx}>📜 {s.split(/\[\[(.+?)\]\]/g).map((part, j) => j % 2 === 1 ? <button key={j} onClick={() => onTeamClick?.(part)} title="Focalizza la mappa su questo team" style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', padding: 0, font: 'inherit', textDecoration: 'underline' }}>{part}</button> : part)}</div>)}</div>);
      })()}
      <div style={{ textAlign: 'center', marginBottom: 4 }}>
        <span style={{ display: 'inline-block', background: '#1c1917', border: '1px solid #7f1d1d', borderRadius: 6, padding: '2px 12px', fontSize: 15, color: '#fde68a', fontWeight: 'bold' }}>⏳ Era {era}</span>
      </div>
      <div style={{ border: '2px solid #374151', background: '#030712', lineHeight: 0 }}>
        <canvas ref={canvasRef} width={VIEW_W * CELL} height={VIEW_H * CELL}
          onClick={onCanvasClick}
          onTouchStart={e => {
            if (e.touches.length === 2) {
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              pinchRef.current = { dist: Math.hypot(dx, dy), zoom };
            }
          }}
          onTouchMove={e => {
            if (e.touches.length === 2 && pinchRef.current) {
              e.preventDefault();
              const dx = e.touches[0].clientX - e.touches[1].clientX;
              const dy = e.touches[0].clientY - e.touches[1].clientY;
              const ratio = Math.hypot(dx, dy) / pinchRef.current.dist;
              setZoom(Math.max(0.5, Math.min(2.5, pinchRef.current.zoom * ratio)));
            }
          }}
          onTouchEnd={() => { pinchRef.current = null; }}
          onPointerDown={e => { dragRef.current = { sx: e.clientX, sy: e.clientY, pan, moved: false }; }}
          onPointerMove={e => {
            const d = dragRef.current;
            if (!d || e.buttons !== 1) return;
            const dx = Math.round((d.sx - e.clientX) / CELL);
            const dy = Math.round((d.sy - e.clientY) / CELL);
            if (dx || dy) { d.moved = true; setPan({ x: d.pan.x + dx, y: d.pan.y + dy }); }
          }}
          onPointerUp={() => { setTimeout(() => { dragRef.current = null; }, 0); }}
          style={{ width: '100%', height: 'auto', display: 'block', cursor: 'grab', touchAction: 'none' }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 56px)', gap: 6, justifyContent: 'center', marginTop: 8 }}>
        <span />
        <button style={{ ...btn, opacity: isFloor(player.x + (0), player.y + (-1)) ? 1 : 0.35 }} onClick={() => move(0, -1)} aria-label="Nord">▲</button>
        <span />
        <button style={{ ...btn, opacity: isFloor(player.x + (-1), player.y + (0)) ? 1 : 0.35 }} onClick={() => move(-1, 0)} aria-label="Ovest">◀</button>
        <button style={{ ...btn, opacity: isFloor(player.x + (0), player.y + (1)) ? 1 : 0.35 }} onClick={() => move(0, 1)} aria-label="Sud">▼</button>
        <button style={{ ...btn, opacity: isFloor(player.x + (1), player.y + (0)) ? 1 : 0.35 }} onClick={() => move(1, 0)} aria-label="Est">▶</button>
      </div>

      <div style={{ marginTop: 10, minHeight: 22, color: hp <= 0 ? '#fff' : '#fde68a', background: hp <= 0 ? '#b91c1c' : 'transparent', fontWeight: hp <= 0 ? 'bold' : 'normal', fontSize: hp <= 0 ? 18 : 14, padding: hp <= 0 ? '10px' : 0, borderRadius: 6, textAlign: 'center' }}>{hp <= 0 ? '💀 SEI MORTO! IL GIOCO È FINITO. Premi 🎲 Nuovo labirinto per ricominciare.' : message}</div>
      <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center' }}>
        Posizione ({player.x}, {player.y}) · {(() => { const near = monsters.filter(m => m.hp > 0).map(m => ({ m, d: Math.abs(m.pos.x - player.x) + Math.abs(m.pos.y - player.y) })).sort((a, b) => a.d - b.d)[0]; return near ? `Nemico più vicino: ${near.m.icon} ${near.m.name} a ${near.d} caselle ${near.m.pos.y < player.y ? '▲' : near.m.pos.y > player.y ? '▼' : ''}${near.m.pos.x < player.x ? '◀' : near.m.pos.x > player.x ? '▶' : ''}` : 'Nessun nemico'; })()} · Passaggi liberi:{' '}
        {[['Nord',0,-1],['Est',1,0],['Sud',0,1],['Ovest',-1,0]].filter(([,dx,dy]) => isFloor(player.x+(dx as number), player.y+(dy as number)) && !doors.has(`${player.x+(dx as number)},${player.y+(dy as number)}`)).map(([n]) => n).join(', ') || 'nessuno'}
        {[['Nord',0,-1],['Est',1,0],['Sud',0,1],['Ovest',-1,0]].filter(([,dx,dy]) => doors.has(`${player.x+(dx as number)},${player.y+(dy as number)}`)).map(([n]) => ` 🔒 Porta chiusa a ${n} (serve chiave)`).join('')}
      </div>

      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button style={{ ...btn, fontSize: 14 }} onClick={attack}>⚔️ Attacca (F)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={defend}>🛡️ Difendi (Q)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={drinkPotion}>🧪 Pozione (E)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={flee}>🏃 Fuggi (R)</button>
        <button style={{ ...btn, fontSize: 14 }} onClick={listTeams}>📋 Elenco team (L)</button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
        <button onClick={() => { localStorage.removeItem('telengard2-save'); setSavedMaze(null); setSeed(s => s + 1); setHp(20); setPlayer({ x: 1, y: 1 }); updateCompanions(Array.from({ length: 4 }, (_, i) => ({ pos: { x: 1, y: 1 }, hp: 12 + i * 2, icon: '🧙' }))); setGold(0); goldRef.current = 0; setLevel(1); setXp(0); setCharLevel(1); charLevelRef.current = 1; setPotions(1); setDefending(false); setPlayerKeys(0); birthsDeathsRef.current = { births: 0, deaths: 0 }; setBirthsDeathsState({ births: 0, deaths: 0 });
          setStats(() => { const roll = () => 3 + Math.floor(Math.random() * 16); return { str: roll(), int: roll(), wis: roll(), con: roll(), dex: roll(), cha: roll() }; });
          extinctRef.current = []; setExtinctTeams([]); onExtinct?.([]); teamXpRef.current = new Map(); wealthRef.current = new Map();
          // Contatori e memorie della vecchia partita: senza azzerarli la prima
          // Cronaca dichiarava estinti tutti i vecchi team, l'Era continuava e
          // il prossimo capitolo saltava i numeri.
          chapterRef.current = 1; lastDominantRef.current = null; eraRef.current = 0; setEra(0);
          chronicleRef.current = new Map(); lastKillerRef.current = new Map();
          teamDeathsRef.current = new Map(); teamIdsRef.current = new Map();
          lastFleeRef.current = new Map(); worldTurnRef.current = 0; trailRef.current = [];
          const chapterOne = ['Capitolo I — Sei sceso nelle sale di mattoni rossi in cerca della Corona di Telengard. Le razze del dungeon si contendono le zone: sfrutta le loro guerre.'];
          storyValueRef.current = chapterOne; setStory(chapterOne);
          onReset?.();
          say('Nuovo labirinto generato: tutto riparte da zero.'); }} style={{ ...btn, fontSize: 13, padding: '6px 10px' }}>🎲 Nuovo labirinto</button>
      </div>
    </div>
  );
}
