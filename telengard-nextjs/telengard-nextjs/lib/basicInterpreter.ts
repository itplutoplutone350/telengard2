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
      this.io.print(out);
      return true;
    }

    // --- INPUT ---
    if (tok === 'INPUT') {
      let rest = s.substring(5).trim();
      let prompt = '';
      if (rest.startsWith('"')) {
        const m = rest.match(/^"([^"]*)"\s*[,;]?\s*(.*)$/);
        if (m) {
          prompt = m[1];
          rest = m[2];
        }
      }
      const varName = rest.trim();
      const val = await this.io.input(prompt);

      if (varName.endsWith('$')) {
        const strVal = val.trim().replace(/^"(.*)"$/, '$1');
        this.stringVars.set(varName.toUpperCase(), strVal);
      } else {
        const numVal = Number(val) || 0;
        this.numericVars.set(varName.toUpperCase(), numVal);
      }
      return true;
    }

    // --- IF ---
    if (tok === 'IF') {
      const srest = s.trim();
      let i = 2;
      while (i < srest.length && srest[i] === ' ') i++;
      let depth = 0;
      let inQuote = false;
      let thenIndex = -1;
      for (let j = i; j < srest.length - 3; j++) {
        const ch = srest[j];
        if (ch === '"') { inQuote = !inQuote; continue; }
        if (inQuote) continue;
        if (ch === '(') { depth++; continue; }
        if (ch === ')') { if (depth > 0) depth--; continue; }
        if (depth === 0 && srest.substring(j, j + 4).toUpperCase() === 'THEN') {
          thenIndex = j;
          break;
        }
      }
      if (thenIndex === -1) return true;
      const condExpr = srest.substring(i, thenIndex).trim();
      const thenPart = srest.substring(thenIndex + 4).trim();
      const cond = this.evalCondition(condExpr);
      if (!cond) return true;
      const numMatch = thenPart.match(/^\s*(\d+)\s*$/);
      if (numMatch) {
        this.gotoLineNumber(Number(numMatch[1]));
        return true;
      }
      const stmts: string[] = [];
      let cur = '', inQ = false;
      for (let k = 0; k < thenPart.length; k++) {
        const ch = thenPart[k];
        if (ch === '"') { inQ = !inQ; cur += ch; continue; }
        if (ch === ':' && !inQ) { if (cur.trim()) stmts.push(cur.trim()); cur = ''; continue; }
        cur += ch;
      }
      if (cur.trim()) stmts.push(cur.trim());
      for (const st of stmts) {
        const ok = await this.execStatement(st);
        if (!ok) return false;
      }
      return true;
    }

    // --- LET / assignments ---
    if (tok === 'LET') return this.execAssign(s.substring(3).trim());
    if (s.includes('=') && !s.startsWith('IF')) return this.execAssign(s);

    // --- GOTO ---
    if (tok === 'GOTO') {
      this.gotoLineNumber(Number(s.substring(4).trim()));
      return true;
    }

    // --- GOSUB / RETURN ---
    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      return true;
    }
    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      if (ret === undefined) throw new Error('RETURN with empty stack');
      this.pc = ret - 1;
      return true;
    }

    // --- FOR / NEXT ---
    if (tok === 'FOR') {
      const m = s.match(/^FOR\s+([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.+)\s+TO\s+(.+?)(?:\s+STEP\s+(.+))?$/i);
      if (!m) throw new Error('Bad FOR: ' + s);
      const v = m[1].toUpperCase();
      const start = this.evalNumeric(m[2]);
      const end = this.evalNumeric(m[3]);
      const step = m[4] ? this.evalNumeric(m[4]) : 1;
      this.numericVars.set(v, start);
      this.forStack.push({ varName: v, end, step, returnLineIdx: this.pc });
      return true;
    }
    if (tok === 'NEXT') {
      const m = s.match(/^NEXT\s*([A-Za-z][A-Za-z0-9_]*)?/i);
      const name = m && m[1] ? m[1].toUpperCase() : undefined;
      if (!this.forStack.length) throw new Error('NEXT without FOR');
      const frame = this.forStack[this.forStack.length - 1];
      if (name && name !== frame.varName) throw new Error('Mismatched NEXT var');
      const v = frame.varName;
      const cur = (this.numericVars.get(v) ?? 0) + frame.step;
      this.numericVars.set(v, cur);
      if ((frame.step >= 0 && cur <= frame.end) || (frame.step < 0 && cur >= frame.end)) {
        this.pc = frame.returnLineIdx;
      } else {
        this.forStack.pop();
      }
      return true;
    }

    // --- DIM ---
    if (tok === 'DIM') {
      const rest = s.substring(3).trim();
      const m = rest.match(/([A-Za-z][A-Za-z0-9_]*)(\$?)[\s]*\(\s*(.+)\s*\)/i);
      if (!m) throw new Error('Bad DIM: ' + s);
      const name = m[1].toUpperCase();
      const isString = m[2] === '$';
      const size = Math.max(0, Math.floor(this.evalNumeric(m[3])));
      if (isString) this.stringArrays.set(name, new Array(size + 1).fill(''));
      else this.numericArrays.set(name, new Array(size + 1).fill(0));
      return true;
    }

    // --- POKE ---
    if (tok === 'POKE') {
      const m = s.match(/^POKE\s+(.+?),\s*(.+)$/i);
      if (!m) throw new Error('Bad POKE: ' + s);
      const addr = Math.floor(this.evalNumeric(m[1]));
      const val = Math.floor(this.evalNumeric(m[2]));
      this.runtime.poke(addr, val);
      return true;
    }

    // --- USR call ---
    if (/^USR\s*\(/i.test(s)) {
      this.evalNumeric(s.replace(/^USR/i, 'USR'));
      return true;
    }

    if (tok === 'REM') return true;
    if (tok === 'END' || tok === 'STOP') return false;
    return true;
  }

  private execAssign(s: string): boolean {
    const m = s.match(/^([A-Za-z][A-Za-z0-9_]*\$?)\s*=\s*(.+)$/i);
    if (!m) throw new Error('Bad assign: ' + s);
    const name = m[1].toUpperCase();
    const rhs = m[2];

    if (name.endsWith('$')) {
      const v = this.evalString(rhs);
      this.stringVars.set(name, v);
    } else {
      const arrm = name.match(/^([A-Za-z][A-Za-z0-9_]*)\s*\(\s*([^\)]+)\s*\)$/i);
      if (arrm) {
        const arrName = arrm[1].toUpperCase();
        const idx = Math.floor(this.evalNumeric(arrm[2]));
        const arr = this.numericArrays.get(arrName) ?? [];
        arr[idx] = this.evalNumeric(rhs);
        this.numericArrays.set(arrName, arr);
      } else {
        const v = this.evalNumeric(rhs);
        this.numericVars.set(name, v);
      }
    }
    return true;
  }

  private evalPrintArgs(arg: string): string {
    if (!arg) return '';
    const parts: string[] = [];
    let cur = '', inq = false;
    for (let i = 0; i < arg.length; i++) {
      const ch = arg[i];
      if (ch === '"') { inq = !inq; cur += ch; continue; }
      if ((ch === ';' || ch === ',') && !inq) { parts.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());

    const out: string[] = [];
    for (const p of parts) {
      let val: string;
      if (p.startsWith('"')) val = this.evalString(p);
      else if (p.endsWith('$')) val = this.stringVars.get(p.toUpperCase()) ?? '';
      else if (/\b[A-Za-z][A-Za-z0-9_]*\b/.test(p)) val = String(this.numericVars.get(p.toUpperCase()) ?? 0);
      else val = String(this.evalNumeric(p));
      out.push(val);
    }
    return out.join('');
  }

  async runAll(): Promise<void> {
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) break;
      const line = this.lines[this.pc];
      const parts: string[] = [];
      let cur = '', inq = false;
      for (let i = 0; i < line.raw.length; i++) {
        const ch = line.raw[i];
        if (ch === '"') { inq = !inq; cur += ch; continue; }
        if (ch === ':' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
        cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      for (const p of parts) {
        const ok = await this.execStatement(p);
        if (!ok) return;
      }
      this.pc++;
    }
  }
}
