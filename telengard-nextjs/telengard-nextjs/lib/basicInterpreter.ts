import { TelengardRuntime, RuntimeIO } from './telengardRuntime';

type Line = { num: number; raw: string };

export class BasicInterpreter {
  lines: Line[] = [];
  lineIndexByNum = new Map<number, number>();
  numericVars = new Map<string, number>();
  stringVars = new Map<string, string>();
  numericArrays = new Map<string, number[]>();
  stringArrays = new Map<string, string[]>();
  pc = 0;
  callStack: number[] = [];
  forStack: { varName: string; end: number; step: number; returnLineIdx: number }[] = [];
  runtime: TelengardRuntime;
  io: RuntimeIO;
  
  // ✅ CORREZIONE 1a: La proprietà 'inputResolver' accetta esplicitamente null.
  private inputResolver: ((v: string) => void) | null = null; 

  constructor(source: string, io: RuntimeIO) {
    this.io = io;
    this.runtime = new TelengardRuntime(io);
    this.parse(source);
  }

  // ✅ CORREZIONE 1b: Il metodo 'setInputResolver' accetta anche 'null' (risolve il Type Error).
  setInputResolver(res: ((v: string) => void) | null) { this.inputResolver = res; }
  getInputResolver() { return this.inputResolver; }

  parse(source: string) {
    const raw = source.replace(/\r/g, '');
    const lines = raw.split('\n')
      .map(l => l.replace(/\t/g, ' ').trim())
      .filter(l => l.length > 0)
      .map(l => {
        const m = l.match(/^(\d+)\s*(.*)$/);
        if (m) return { num: parseInt(m[1], 10), raw: m[2].trim() };
        return null;
      })
      .filter(Boolean) as Line[];
    lines.sort((a, b) => a.num - b.num);
    this.lines = lines;
    this.lineIndexByNum.clear();
    for (let i = 0; i < lines.length; i++) {
        this.lineIndexByNum.set(lines[i].num, i);
        // [DEBUG] Mappa l'indice e il numero di riga
        console.log(`[PARSE] Line ${lines[i].num} mapped to index ${i}`); 
    }
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    // [DEBUG] Log per GOTO/GOSUB
    console.log(`[GOTO/GOSUB] Attempting jump to line ${n}. Current PC: ${this.pc}`);
    
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    
    this.pc = idx;
    // [DEBUG] Conferma del PC
    console.log(`[GOTO/GOSUB] PC successfully set to index ${this.pc} (Line ${n})`);
  }

evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    // Correzione RND(x): genera interi da 1 a X
    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg); 
      // Formula: Math.floor(random * val) + 1  => Range [1, val]
      const r = Math.floor(this.runtime.rnd() * val) + 1; 
      
      console.log(`[RND] Evaluated RND(${val}) => ${r}`); 
      return String(r);
    });

    e = e.replace(/INT\s*\(/gi, 'Math.floor(');
    e = e.replace(/PEEK\s*\(/gi, 'this.runtime.peek(');
    e = e.replace(/USR\s*\(/gi, 'this.runtime.usr(');

    // sostituisci variabili numeriche
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });
    
    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      return Number(v) || 0;
    } catch (err) {
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  
  evalString(expr: string): string {
    if (!expr) return '';
    let e = expr.trim();
    const literalMatch = e.match(/^"(.*)"$/s);
    if (literalMatch) {
      return literalMatch[1];
    }
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
      const val = this.stringVars.get(v.toUpperCase()) ?? '';
      return JSON.stringify(val);
    });
    try {
      const fn = new Function('return (' + e + ');');
      const v = fn.call(this);
      return String(v ?? '');
    } catch (err) {
      return '';
    }
  }

private evalCondition(cond: string): boolean {
  if (!cond) return false;

  // Normalizza operatori BASIC -> JS (<> -> !=)
  let c = cond.trim().replace(/<>/g, '!=');

  // Prima sostituiamo le variabili stringa (quelle con $)
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, name) => {
    const key = name.toUpperCase() + '$';
    const val
