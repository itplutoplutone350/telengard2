import { TelengardRuntime, RuntimeIO } from './telengardRuntime';

type Line = { num: number; raw: string };
type ForContext = { varName: string; end: number; step: number; returnLineIdx: number };

export class BasicInterpreter {
  lines: Line[] = [];
  lineIndexByNum = new Map<number, number>();
  numericVars = new Map<string, number>();
  stringVars = new Map<string, string>();
  numericArrays = new Map<string, number[]>();
  stringArrays = new Map<string, string[]>();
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

  // ----------------------------------------------------
  // 🧩 PARSER
  // ----------------------------------------------------
  parse(source: string) {
    const raw = source.replace(/\r/g, '');
    const lines = raw.split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 0)
      .map(l => {
        const m = l.match(/^(\d+)\s+(.*)$/);
        if (m) {
          return { num: parseInt(m[1], 10), raw: m[2].trim() };
        }
        return null;
      })
      .filter(Boolean) as Line[];

    lines.sort((a, b) => a.num - b.num);
    this.lines = lines;
    this.lineIndexByNum.clear();
    for (let i = 0; i < lines.length; i++) {
      this.lineIndexByNum.set(lines[i].num, i);
    }
    this.pc = 0;
  }

  // ----------------------------------------------------
  // 🔢 NUMERIC EXPRESSIONS
  // ----------------------------------------------------
  evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg);
      const r = Math.floor(this.runtime.rnd() * val);
      return String(r);
    });

    e = e.replace(/INT\s*\(([^)]*)\)/gi, (_m, arg) => {
      const v = Math.floor(this.evalNumeric(arg));
      return String(v);
    });

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      return Number(v) || 0;
    } catch {
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  // ----------------------------------------------------
  // 🔤 STRING EXPRESSIONS
  // ----------------------------------------------------
  evalString(expr: string): string {
    if (!expr) return '';
    let e = expr.trim();
    const literalMatch = e.match(/^"(.*)"$/s);
    if (literalMatch) return literalMatch[1];

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, v) => {
      const key = v.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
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

  // ----------------------------------------------------
  // 🧮 CONDITIONS
  // ----------------------------------------------------
  private evalCondition(cond: string): boolean {
    if (!cond) return false;
    let c = cond.trim().replace(/<>/g, '!=');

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
      return false;
    }
  }

  // ----------------------------------------------------
  // 🔁 EXECUTION
  // ----------------------------------------------------
  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();

    // PRINT
    if (tok === 'PRINT') {
      const rest = s.substring(5).trim();
      const out = this.evalPrintArgs(rest);
      this.io.print(out);
      return true;
    }

    // INPUT
    if (tok === 'INPUT') {
      let rest = s.substring(5).trim();
      let prompt = '';
      if (rest.startsWith('"')) {
        const m = rest.match(/^"([^"]*)"\s*[,;]?\s*(.*)$/);
        if (m) { prompt = m[1]; rest = m[2]; }
      }
      const varName = rest.trim();
      await new Promise<void>((resolve) => {
        const resolver = (val: string) => {
          if (varName.endsWith('$')) {
            const strVal = val.trim().replace(/^"(.*)"$/, '$1');
            this.stringVars.set(varName.toUpperCase(), strVal);
          } else {
            const numVal = Number(val) || 0;
            this.numericVars.set(varName.toUpperCase(), numVal);
          }
          this.setInputResolver(null);
          resolve();
        };
        this.setInputResolver(resolver);
        this.io.print(prompt);
      });
      return true;
    }

    // FOR
    if (tok === 'FOR') {
      const m = s.match(/^FOR\s+([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^ ]+)\s+TO\s+([^ ]+)(?:\s+STEP\s+(.+))?/i);
      if (!m) throw new Error('Bad FOR syntax: ' + s);
      const varName = m[1].toUpperCase();
      const start = this.evalNumeric(m[2]);
      const end = this.evalNumeric(m[3]);
      const step = m[4] ? this.evalNumeric(m[4]) : 1;
      this.numericVars.set(varName, start);
      this.forStack.push({ varName, end, step, returnLineIdx: this.pc });
      return true;
    }

    // NEXT
    if (tok === 'NEXT') {
      const varName = s.split(/\s+/)[1]?.toUpperCase() ?? this.forStack[this.forStack.length - 1]?.varName;
      const loop = this.forStack.slice().reverse().find(f => f.varName === varName);
      if (!loop) throw new Error('NEXT without FOR: ' + s);

      const curVal = (this.numericVars.get(varName) ?? 0) + loop.step;
      this.numericVars.set(varName, curVal);

      const done = loop.step > 0 ? curVal > loop.end : curVal < loop.end;
      if (!done) {
        this.pc = loop.returnLineIdx;
        return false;
      } else {
        this.forStack.pop();
        return true;
      }
    }

    // LET / assignment
    if (tok === 'LET' || (s.includes('=') && !s.startsWith('IF'))) {
      const m = s.match(/^LET\s+(.+)$/i);
      const expr = m ? m[1] : s;
      return this.execAssign(expr);
    }

    // GOTO
    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      return false;
    }

    // GOSUB
    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      return false;
    }

    // RETURN
    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      if (ret === undefined) throw new Error('RETURN without GOSUB');
      this.pc = ret;
      return false;
    }

    // IF ... THEN
    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
      if (!m) return true;
      const condExpr = m[1].trim();
      const thenPart = m[2].trim();
      if (this.evalCondition(condExpr)) {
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
        const numVal = this.numericVars.get(p.toUpperCase());
        val = numVal !== undefined ? String(numVal) : String(this.evalNumeric(p));
      }
      out.push(val);
    }
    return out.join(' ');
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
  }

  // ----------------------------------------------------
  // 🏃 MAIN LOOP
  // ----------------------------------------------------
  async runAll(): Promise<void> {
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) break;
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
  }
}
