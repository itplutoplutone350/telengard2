import { TelengardRuntime, RuntimeIO } from './telengardRuntime';

type Line = { num: number; raw: string };

type ForContext = {
  varName: string;
  end: number;
  step: number;
  returnLineIdx: number; // index in this.lines where FOR was encountered
};

export class BasicInterpreter {
  lines: Line[] = [];
  lineIndexByNum = new Map<number, number>();
  numericVars = new Map<string, number>();
  stringVars = new Map<string, string>();
  pc = 0;
  callStack: number[] = [];
  forStack: ForContext[] = [];
  runtime: TelengardRuntime;
  io: RuntimeIO;

  private inputResolver: ((v: string) => void) | null = null;

  constructor(source: string, io: RuntimeIO) {
    this.io = io;
    this.runtime = new TelengardRuntime(io);
    this.parse(source);
  }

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
    for (let i = 0; i < lines.length; i++) this.lineIndexByNum.set(lines[i].num, i);
    this.pc = 0;
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
    console.log(`[GOTO] set PC -> index ${idx} (line ${n})`);
  }

  // -----------------------
  // Numeric evaluation
  // -----------------------
  evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg);
      if (val <= 1) return String(this.runtime.rnd());
      return String(Math.floor(this.runtime.rnd() * val));
    });

    e = e.replace(/INT\s*\(([^)]*)\)/gi, (_m, arg) => String(Math.floor(this.evalNumeric(arg))));

    e = e.replace(/PEEK\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.peek(${Math.floor(this.evalNumeric(arg))})`);
    e = e.replace(/USR\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.usr(${Math.floor(this.evalNumeric(arg))})`);

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      const n = Number(v);
      return isNaN(n) ? 0 : n;
    } catch {
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  // -----------------------
  // String evaluation
  // -----------------------
  evalString(expr: string): string {
    if (!expr) return '';
    let e = expr.trim();

    const literal = e.match(/^"(.*)"$/s);
    if (literal) return literal[1];

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, v) => {
      const key = v.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
      return JSON.stringify(val);
    });

    try {
      const fn = new Function(`return (${e});`);
      const v = fn.call(this);
      return String(v ?? '');
    } catch {
      return '';
    }
  }

  // -----------------------
  // Condition evaluator (patched with AND/OR support)
  // -----------------------
  private evalCondition(cond: string): boolean {
    if (!cond) return false;
    let c = cond.trim().replace(/<>/g, '!=');

    // ✅ PATCH 1: Support BASIC logical operators
    c = c.replace(/\bAND\b/gi, '&&').replace(/\bOR\b/gi, '||');

    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, name) => {
      const key = name.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
      return JSON.stringify(val);
    });

    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    c = c.replace(/([^<>=!])=([^=])/g, (_m, a, b) => `${a}==${b}`);
    c = c.replace(/==+/g, '==');

    try {
      const fn = new Function('return (' + c + ');');
      return Boolean(fn.call(this));
    } catch {
      console.warn('[evalCondition] Error evaluating:', c);
      return false;
    }
  }

  // -----------------------
  // Assignment
  // -----------------------
  private execAssign(s: string): boolean {
    const m = s.match(/^([A-Za-z][A-Za-z0-9_]*\$?)\s*=\s*(.+)$/i);
    if (!m) throw new Error('Bad assign: ' + s);
    const name = m[1].toUpperCase();
    const rhs = m[2];
    if (name.endsWith('$')) {
      const v = this.evalString(rhs);
      this.stringVars.set(name, v);
    } else {
      const v = this.evalNumeric(rhs);
      this.numericVars.set(name, v);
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
      else {
        const nv = this.numericVars.get(p.toUpperCase());
        val = nv !== undefined ? String(nv) : String(this.evalNumeric(p));
      }
      out.push(val);
    }
    return out.join(' ');
  }

  // -----------------------
  // Execute one statement
  // -----------------------
  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();

    if (tok === 'LET' || (s.includes('=') && !s.startsWith('IF') && !s.startsWith('FOR')))
      return this.execAssign(s.replace(/^LET\s+/i, ''));

    if (tok === 'PRINT') {
      const rest = s.substring(5).trim();
      const out = this.evalPrintArgs(rest);
      this.io.print(out);
      return true;
    }

    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      return false;
    }

    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      return false;
    }

    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      if (ret === undefined) throw new Error('RETURN without GOSUB');
      this.pc = ret;
      return false;
    }

    // IF ... THEN ...
    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
      if (!m) return true;
      const condExpr = m[1].trim();
      const thenPart = m[2].trim();
      const cond = this.evalCondition(condExpr);
      if (cond) {
        const subParts: string[] = [];
        let cur = '', inq = false;
        for (let i = 0; i < thenPart.length; i++) {
          const ch = thenPart[i];
          if (ch === '"') { inq = !inq; cur += ch; continue; }
          if (ch === ':' && !inq) { subParts.push(cur.trim()); cur = ''; continue; }
          cur += ch;
        }
        if (cur.trim()) subParts.push(cur.trim());
        for (const sp of subParts) {
          const ok = await this.execStatement(sp);
          if (!ok) return false;
        }
      }
      return true;
    }

    if (tok === 'END' || tok === 'STOP') return false;
    if (tok === 'REM') return true;

    return true;
  }

  // -----------------------
  // Main loop (patched with async yield)
  // -----------------------
  async runAll(): Promise<void> {
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) break;

      // ✅ PATCH 2: allow UI refresh in loops
      await new Promise(r => setTimeout(r, 0));

      const line = this.lines[this.pc];
      const parts: string[] = [];
      let cur = '', inq = false;
      if (/^\s*IF\s+/i.test(line.raw)) {
        parts.push(line.raw.trim());
      } else {
        for (let i = 0; i < line.raw.length; i++) {
          const ch = line.raw[i];
          if (ch === '"') { inq = !inq; cur += ch; continue; }
          if (ch === ':' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
          cur += ch;
        }
        if (cur.trim()) parts.push(cur.trim());
      }

      let jumped = false;
      for (const p of parts) {
        const ok = await this.execStatement(p);
        if (!ok) { jumped = true; break; }
      }

      if (!jumped) this.pc++;
    }
    console.log('[RUNALL] Program finished.');
  }
}
