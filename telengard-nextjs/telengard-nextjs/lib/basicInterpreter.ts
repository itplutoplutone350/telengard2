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

  setInputResolver(res: (v: string) => void) {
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

  console.log(`\n[evalNumeric] =========================`);
  console.log(`[evalNumeric] Original expr: "${expr}"`);

  // Gestione degli array numerici
  e = e.replace(/([A-Za-z][A-Za-z0-9_]*)\s*\(\s*([^\)]+)\s*\)/gi, (m, name, idx) => {
    name = name.toUpperCase();
    const id = Math.floor(this.evalNumeric(idx));
    const arr = this.numericArrays.get(name) ?? [];
    const val = arr[id] ?? 0;
    console.log(`[evalNumeric] Replacing ${name}(${id}) -> ${val}`);
    return String(val);
  });

  // Funzioni BASIC → runtime esplicito
// Gestione funzioni BASIC → runtime
e = e.replace(/\bRND\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.rnd(${inner})`);
e = e.replace(/\bINT\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.int(${inner})`);
e = e.replace(/\bABS\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.abs(${inner})`);
e = e.replace(/\bSGN\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.sgn(${inner})`);
e = e.replace(/\bSIN\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.sin(${inner})`);
e = e.replace(/\bCOS\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.cos(${inner})`);
e = e.replace(/\bTAN\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.tan(${inner})`);
e = e.replace(/\bSQR\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.sqr(${inner})`);
e = e.replace(/\bLOG\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.log(${inner})`);
e = e.replace(/\bEXP\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.exp(${inner})`);
e = e.replace(/\bPEEK\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.peek(${inner})`);
e = e.replace(/\bUSR\s*\(([^()]*)\)/gi, (_, inner) => `this.runtime.usr(${inner})`);
  // Variabili numeriche
  e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
    const up = m.toUpperCase();
    if (this.numericVars.has(up)) {
      const val = this.numericVars.get(up);
      console.log(`[evalNumeric] Substituting var ${up}=${val}`);
      return String(val);
    }
    return m;
  });

  console.log(`[evalNumeric] After replacements: "${e}"`);

  try {
    // 🔧 Passiamo esplicitamente il runtime come parametro della Function
    const fn = new Function('runtime', 'return (' + e + ');');

    console.log(`[evalNumeric] Calling fn(runtime) ...`);
    const v = fn.call(this, this.runtime); // <— qui passa esplicitamente runtime

    const n = Number(v);
    console.log(`[evalNumeric] Evaluated value: ${v} (numeric=${n})`);

    if (isNaN(n)) {
      console.warn(`[evalNumeric] Result is NaN → returning 0`);
      return 0;
    }

    return n;
  } catch (err) {
    console.error(`[evalNumeric] Error evaluating "${e}"`, err);
    const n = Number(e);
    console.log(`[evalNumeric] Fallback Number("${e}") = ${n}`);
    return isNaN(n) ? 0 : n;
  }
}


  evalString(expr: string): string {
    if (!expr) return '';
    console.log(`[evalString] Original expression: "${expr}"`);

    let e = expr.trim();

    const literalMatch = e.match(/^"(.*)"$/s);
    if (literalMatch) {
      console.log(`[evalString] Literal string detected: "${literalMatch[1]}"`);
      return literalMatch[1];
    }

    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
      const val = this.stringVars.get(v.toUpperCase()) ?? '';
      console.log(`[evalString] Replacing variable ${v}$ with "${val}"`);
      return JSON.stringify(val);
    });

    try {
      const fn = new Function('return (' + e + ');');
      const v = fn.call(this);
      console.log(`[evalString] Evaluated result: "${v}"`);
      return String(v ?? '');
    } catch (err) {
      console.log(`[evalString] Error evaluating expression:`, err);
      return '';
    }
  }

  private evalCondition(cond: string): boolean {
    if (!cond) return false;
    let c = cond.replace(/<>/g, '!=');
    c = c.replace(/RND\s*\(/gi, 'this.runtime.rnd(');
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

    if (tok === 'PRINT') {
      const rest = s.substring(5).trim();
      const out = this.evalPrintArgs(rest);
      this.io.print(out);
      return true;
    }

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
      console.log(`[INPUT] Prompt: "${prompt}", Variable: ${varName}`);
      const val = await this.io.input(prompt);
      console.log(`[INPUT] Raw value entered: "${val}"`);

      if (varName.endsWith('$')) {
        const strVal = val.trim().replace(/^"(.*)"$/, '$1');
        this.stringVars.set(varName.toUpperCase(), strVal);
        console.log(`[INPUT] Saved string variable ${varName.toUpperCase()} = "${strVal}"`);
      } else {
        const numVal = Number(val) || 0;
        this.numericVars.set(varName.toUpperCase(), numVal);
        console.log(`[INPUT] Saved numeric variable ${varName.toUpperCase()} = ${numVal}`);
      }
      return true;
    }

    if (tok === 'LET') {
      const rest = s.substring(3).trim();
      return this.execAssign(rest);
    }
    if (s.includes('=') && !s.startsWith('IF')) {
      return this.execAssign(s);
    }

    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      return true;
    }

    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+)\s+THEN\s+(\d+)/i);
      if (!m) return true;
      const condExpr = m[1];
      const lineNo = Number(m[2]);
      const cond = this.evalCondition(condExpr);
      if (cond) this.gotoLineNumber(lineNo);
      return true;
    }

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

    if (tok === 'POKE') {
      const m = s.match(/^POKE\s+(.+?),\s*(.+)$/i);
      if (!m) throw new Error('Bad POKE: ' + s);
      const addr = Math.floor(this.evalNumeric(m[1]));
      const val = Math.floor(this.evalNumeric(m[2]));
      this.runtime.poke(addr, val);
      return true;
    }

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
      console.log(`[ASSIGN] ${name} = "${v}"`);
    } else {
      const arrm = name.match(/^([A-Za-z][A-Za-z0-9_]*)\s*\(\s*([^\)]+)\s*\)$/i);
      if (arrm) {
        const arrName = arrm[1].toUpperCase();
        const idx = Math.floor(this.evalNumeric(arrm[2]));
        const arr = this.numericArrays.get(arrName) ?? [];
        arr[idx] = this.evalNumeric(rhs);
        this.numericArrays.set(arrName, arr);
        console.log(`[ASSIGN] ${arrName}(${idx}) = ${arr[idx]}`);
      } else {
        const v = this.evalNumeric(rhs);
        this.numericVars.set(name, v);
        console.log(`[ASSIGN] ${name} = ${v}`);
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
      if (p.startsWith('"')) {
        val = this.evalString(p);
      } else if (/\b[A-Za-z][A-Za-z0-9_]*\$?\b/.test(p)) {
        if (p.endsWith('$')) val = this.stringVars.get(p.toUpperCase()) ?? '';
        else val = String(this.numericVars.get(p.toUpperCase()) ?? 0);
      } else {
        val = String(this.evalNumeric(p));
      }
      console.log(`[PRINT] Part: "${p}" => "${val}"`);
      out.push(val);
    }
    const finalOut = out.join(' ');
    console.log(`[PRINT] Final output: "${finalOut}"`);
    return finalOut;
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
