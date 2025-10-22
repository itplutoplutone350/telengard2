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
  private inputResolver: ((v: string) => void) | null = null;

  constructor(source: string, io: RuntimeIO) {
    this.io = io;
    this.runtime = new TelengardRuntime(io);
    this.parse(source);
  }

  setInputResolver(res: (v: string) => void) { this.inputResolver = res; }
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
    for (let i = 0; i < lines.length; i++) this.lineIndexByNum.set(lines[i].num, i);
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
  }

  evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    // Gestione array numerici
    e = e.replace(/([A-Za-z][A-Za-z0-9_]*)\s*\(\s*([^\)]+)\s*\)/gi, (m, name, idx) => {
      name = name.toUpperCase();
      const id = Math.floor(this.evalNumeric(idx));
      const arr = this.numericArrays.get(name) ?? [];
      return String(arr[id] ?? 0);
    });

    // Gestione RND(n) come intero tra 1 e n
    e = e.replace(/RND\s*\(\s*([^\)]+)\s*\)/gi, (_, arg) => {
      const n = Math.floor(this.evalNumeric(arg));
      const r = Math.floor(this.runtime.rnd() * n) + 1;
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
      const fn = new Function('return (' + e + ');');
      const v = fn.call(this);
      return Number(v) || 0;
    } catch {
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  evalString(expr: string): string {
    if (!expr) return '';
    let e = expr.trim();

    const literalMatch = e.match(/^"(.*)"$/s);
    if (literalMatch) return literalMatch[1];

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
      const val = this.stringVars.get(v.toUpperCase()) ?? '';
      return JSON.stringify(val);
    });

    try {
      const fn = new Function('return (' + e + ');');
      const v = fn.call(this);
      return String(v ?? '');
    } catch {
      return '';
    }
  }

  private evalCondition(cond: string): boolean {
    if (!cond) return false;
    let c = cond.replace(/<>/g, '!=');
    c = c.replace(/RND\s*\(\s*([^\)]+)\s*\)/gi, (_, arg) => {
      const n = Math.floor(this.evalNumeric(arg));
      const r = Math.floor(this.runtime.rnd() * n) + 1;
      return String(r);
    });
    c = c.replace(/PEEK\s*\(/gi, 'this.runtime.peek(');
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });
    try {
      const fn = new Function('return (' + c + ');');
      return Boolean(fn.call(this));
    } catch {
      return false;
    }
  }

  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();

    // --- PRINT ---
    if (tok === 'PRINT') {
      const rest = s.substring(5).trim();
      const out = this.evalPrintArgs(rest);
      this.io.print(o
