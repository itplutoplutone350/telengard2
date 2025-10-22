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
  const original = expr.trim();
  try {
    // 1️⃣ Gestione diretta di RND()
    const rndPattern = /RND\s*\(\s*([0-9A-Za-z+\-*/. ]*)\s*\)/gi;
    let e = original.replace(rndPattern, (_, arg) => {
      const val = arg.trim() ? this.evalNumeric(arg.trim()) : undefined;
      const rnd = this.runtime.rnd(val);
      console.log(`[RND] Evaluated RND(${arg}) => ${rnd}`);
      return String(rnd);
    });

    // 2️⃣ Funzioni BASIC comuni
    e = e.replace(/\bINT\s*\(/gi, 'Math.floor(');
    e = e.replace(/\bPEEK\s*\(/gi, 'this.runtime.peek(');
    e = e.replace(/\bUSR\s*\(/gi, 'this.runtime.usr(');

    // 3️⃣ Variabili numeriche
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    // 4️⃣ Esecuzione sicura
    const fn = new Function('runtime', `return (${e});`);
    const result = fn(this.runtime);
    return Number(result) || 0;
  } catch (err) {
    console.warn(`[evalNumeric] Error evaluating "${expr}"`, err);
    const n = Number(expr);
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

  console.log('[evalCondition] Original condition:', cond);

  // Normalizza gli operatori BASIC → JS
  let e = cond
    .replace(/=/g, '==')
    .replace(/<==/g, '<=')
    .replace(/<>/g, '!=')
    .replace(/==+/g, '==')
    .replace(/RND\s*\(/gi, 'this.runtime.rnd(')
    .replace(/PEEK\s*\(/gi, 'this.runtime.peek(');

  // 🔹 Sostituisci variabili stringa ($)
  e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
    const up = v.toUpperCase();
    const val = this.stringVars.get(up + '$') ?? '';
    console.log(`[evalCondition] Replace ${up}$ -> "${val}"`);
    return JSON.stringify(val);
  });

  // 🔹 Sostituisci variabili numeriche
  e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
    const up = m.toUpperCase();
    if (this.numericVars.has(up)) {
      const val = this.numericVars.get(up) ?? 0;
      console.log(`[evalCondition] Replace ${up} -> ${val}`);
      return String(val);
    }
    return m;
  });

  console.log('[evalCondition] After replacements:', e);

  try {
    const fn = new Function('return (' + e + ');');
    const result = Boolean(fn.call(this));
    console.log('[evalCondition] Evaluated result:', result);
    return result;
  } catch (err) {
    console.warn('[evalCondition] Error evaluating:', e, err);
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
  console.log('[IF] Parsing statement:', s);

  const m = s.match(/^IF\s+(.+)\s+THEN\s+(.+)$/i);
  if (!m) {
    console.warn('[IF] Bad syntax, skipping:', s);
    return true;
  }

  const condExpr = m[1];
  const thenPart = m[2].trim();
  console.log('[IF] Condition expression:', condExpr);
  console.log('[IF] THEN part:', thenPart);

  const cond = this.evalCondition(condExpr);
  console.log('[IF] Condition result:', cond);

  if (cond) {
    // Caso 1: THEN contiene solo un numero → GOTO implicito
    if (/^\d+$/.test(thenPart)) {
      const lineNo = Number(thenPart);
      console.log(`[IF] TRUE → jumping to line ${lineNo}`);
      this.gotoLineNumber(lineNo);
    } else {
      console.log(`[IF] TRUE → executing inline THEN statement: "${thenPart}"`);
      await this.execStatement(thenPart);
    }
  } else {
    console.log('[IF] Condition is FALSE → skipping THEN part');
  }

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
