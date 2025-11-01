import { TelengardRuntime, RuntimeIO } from './telengardRuntime';

type Line = { num: number; raw: string };

export class BasicInterpreter {
  lines: Line[] = [];
  lineIndexByNum = new Map<number, number>();
  numericVars = new Map<string, number>();
  stringVars = new Map<string, string>();
  numericArrays = new Map<string, number[]>();
  stringArrays = new Map<string, string[]>();
  private pendingThenStack: { lineIndex: number; remaining: string[] }[] = [];
  pc = 0;
  callStack: number[] = [];
  runtime: TelengardRuntime;
  io: RuntimeIO;

  private inputResolver: ((v: string) => void) | null = null;

  constructor(source: string, io: RuntimeIO) {
    this.io = io;
    this.runtime = new TelengardRuntime(io);
    this.parse(source);
  }

  setInputResolver(res: ((v: string) => void) | null) {
    this.inputResolver = res;
  }

  getInputResolver() {
    return this.inputResolver;
  }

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
      console.log(`[PARSE] Line ${lines[i].num} mapped to index ${i}`);
    }
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
    console.log(`[GOTO/GOSUB] Jump to line ${n} (index ${idx})`);
  }

  // ==========================
  // 🔢 NUMERIC EXPRESSIONS
  // ==========================
  evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    // --- RND(x) ---
    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg);
      let r: number;
      if (val <= 1) {
        // Float [0,1)
        r = this.runtime.rnd();
        console.log(`[RND] RND(${val}) => ${r.toFixed(3)} (float)`);
      } else {
        // Intero 1..n
        r = Math.floor(this.runtime.rnd() * val) + 1;
        console.log(`[RND] RND(${val}) => ${r} (int)`);
      }
      return String(r);
    });

    // --- INT(x) ---
    e = e.replace(/INT\s*\(([^)]*)\)/gi, (_m, arg) => {
      const v = Math.floor(this.evalNumeric(arg));
      return String(v);
    });

    // --- PEEK(x), USR(x) ---
    e = e.replace(/PEEK\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.peek(${this.evalNumeric(arg)})`);
    e = e.replace(/USR\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.usr(${this.evalNumeric(arg)})`);

    // --- Variabili numeriche ---
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      const num = Number(v);
      if (isNaN(num)) return 0;
      return num;
    } catch (err) {
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  // ==========================
  // 🔤 STRING EXPRESSIONS
  // ==========================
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

  // ==========================
  // ❓ CONDITIONALS
  // ==========================
  private evalCondition(cond: string): boolean {
    if (!cond) return false;

    console.log(`[evalCondition] "${cond}"`);
    let c = cond.trim().replace(/<>/g, '!=');

    // String vars
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, name) => {
      const key = name.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
      return JSON.stringify(val);
    });

    // Numeric vars
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    // Single '=' → '=='
    c = c.replace(/([^<>=!])=([^=])/g, (_m, a, b) => `${a}==${b}`);
    c = c.replace(/==+/g, '==');

    try {
      const fn = new Function('return (' + c + ');');
      const res = Boolean(fn.call(this));
      console.log(`[evalCondition] => ${res}`);
      return res;
    } catch {
      return false;
    }
  }

  // ==========================
  // 🧩 EXECUTION ENGINE
  // ==========================
  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();
    const currentLine = this.lines[this.pc]?.num ?? 'N/A';
    console.log(`[EXEC] Line ${currentLine}: ${s}`);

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

    console.warn(`[WARN] Unknown token: ${tok}`);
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
      console.log(`[ASSIGN] ${name} = "${v}"`);
    } else {
      const v = this.evalNumeric(rhs);
      this.numericVars.set(name, v);
      console.log(`[ASSIGN] ${name} = ${v}`);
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


  async runAll(): Promise<void> {
  while (true) {
    if (this.pc < 0 || this.pc >= this.lines.length) break;

    const line = this.lines[this.pc];
    console.log(`\n[RUNALL] ${line.num}: ${line.raw}`);

    // --- Parsing line in parts ---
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

    // --- Execute all statements in the line ---
    let jumped = false;
    for (const p of parts) {
      const ok = await this.execStatement(p);
      if (!ok) {
        jumped = true;
        console.log(`[RUNALL] Flow control triggered on "${p}". PC now = ${this.pc}`);
        break;
      }
    }

    // --- CONTROLLO CRITICO ---
    if (jumped) {
     console.log(`[RUNALL] Jump detected, waiting a tick before continuing (PC=${this.pc})`);
     await new Promise(r => setTimeout(r, 0));  // <-- qui
     continue;
    }
    this.pc++;
  }

  console.log('[RUNALL] Program finished.');
}


}
