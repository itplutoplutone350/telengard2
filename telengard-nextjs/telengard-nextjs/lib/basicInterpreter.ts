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
    for (let i = 0; i < lines.length; i++) {
      this.lineIndexByNum.set(lines[i].num, i);
    }
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    console.log(`[GOTO/GOSUB] → Jumping to line ${n} (index ${idx}), from PC=${this.pc}`);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
  }

evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    // Sostituisci RND(x) con la logica corretta (da 1 a X)
    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg); // Qui 'val' è il limite superiore (es. 5)
      
      // ✅ NUOVA FORMULA: Math.floor(random * val) + 1 
      //    Se random è [0, 1) e val è 5: 
      //    Risultato sarà [0, 4] + 1, cioè [1, 5]
      const r = Math.floor(this.runtime.rnd() * val) + 1; 
      
      console.log(`[RND] Evaluated RND(${val}) => ${r}`); // Mantieni il log di debug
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

    // Replace string variables (capture name without $ then append)
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, v) => {
      const key = v.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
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
    let c = cond.trim().replace(/<>/g, '!=');
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, v) => JSON.stringify(this.stringVars.get(v.toUpperCase() + '$') ?? ''));
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      return this.numericVars.has(up) ? String(this.numericVars.get(up)) : m;
    });
    c = c.replace(/([^<>=!])=([^=])/g, (_m, a, b) => `${a}==${b}`);
    try {
      const res = Boolean(Function(`return (${c});`)());
      console.log(`[evalCondition] "${cond}" → "${c}" = ${res}`);
      return res;
    } catch (e) {
      console.warn(`[evalCondition] error evaluating "${c}"`, e);
      return false;
    }
  }

  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();
    const currentLine = this.lines[this.pc]?.num ?? -1;
    console.log(`\n[EXEC] Line ${currentLine} | Token=${tok} | "${s}"`);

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
        if (m) { prompt = m[1]; rest = m[2]; }
      }
      const varName = rest.trim();
      console.log(`[INPUT] Awaiting input for ${varName} with prompt "${prompt}"`);

      await new Promise<void>((resolve) => {
        const resolver = (val: string) => {
          console.log(`[INPUT] Received value "${val}" for ${varName}`);
          if (varName.endsWith('$')) this.stringVars.set(varName.toUpperCase(), val.trim());
          else this.numericVars.set(varName.toUpperCase(), Number(val) || 0);
          this.setInputResolver(null);
          resolve();
        };
        this.setInputResolver(resolver);
        this.io.print(prompt);
      });

      return true;
    }

    if (tok === 'LET' || (s.includes('=') && !s.startsWith('IF'))) {
      const m = s.match(/^LET\s+(.+)$/i);
      const expr = m ? m[1] : s;
      return this.execAssign(expr);
    }

    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      console.log(`[GOTO] → ${n}`);
      return false;
    }

    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      console.log(`[GOSUB] call ${n}, pushing return=${this.pc + 1}`);
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      return false;
    }

    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      console.log(`[RETURN] popping to ${ret}, stack=[${this.callStack.join(',')}]`);
      if (ret === undefined) throw new Error('RETURN without GOSUB');
      this.pc = ret;
      return false;
    }

    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
      if (!m) return true;
      const cond = this.evalCondition(m[1]);
      console.log(`[IF] ${m[1]} → ${cond}`);
      if (cond) {
        const thenPart = m[2];
        const subParts = thenPart.split(':').map(p => p.trim()).filter(Boolean);
        for (const sp of subParts) {
          const ok = await this.execStatement(sp);
          if (!ok) return false;
        }
      }
      return true;
    }

    if (tok === 'END' || tok === 'STOP') {
      console.log(`[END] Program terminated`);
      return false;
    }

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
      console.log(`[ASSIGN] ${name} = "${v}"`);
    } else {
      const v = this.evalNumeric(rhs);
      this.numericVars.set(name, v);
      console.log(`[ASSIGN] ${name} = ${v}`);
    }
    return true;
  }

  private evalString(expr: string): string {
    const m = expr.match(/^"(.*)"$/);
    if (m) return m[1];
    const key = expr.toUpperCase();
    if (this.stringVars.has(key)) return this.stringVars.get(key)!;
    return expr;
  }

  private evalNumeric(expr: string): number {
    const n = Number(expr);
    if (!isNaN(n)) return n;
    const key = expr.toUpperCase();
    return this.numericVars.get(key) ?? 0;
  }

  private evalPrintArgs(arg: string): string {
    const parts = arg.split(/[,;]/).map(p => p.trim()).filter(Boolean);
    return parts.map(p => p.startsWith('"') ? this.evalString(p) : (p.endsWith('$') ? this.stringVars.get(p.toUpperCase()) ?? '' : String(this.evalNumeric(p)))).join(' ');
  }

  async runAll(): Promise<void> {
    console.log('[RUNALL] Starting execution...');
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) {
        console.log('[RUNALL] PC out of range, stop.');
        break;
      }

      const line = this.lines[this.pc];
      console.log(`\n[RUNALL] Line ${line.num} (index ${this.pc}) START | Stack=[${this.callStack.join(',')}]`);

      const parts = [];
      let cur = '', inq = false;
      if (/^\s*IF\s+/i.test(line.raw)) parts.push(line.raw.trim());
      else {
        for (const ch of line.raw) {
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

      if (!jumped) {
        this.pc++;
        console.log(`[RUNALL] → advance to ${this.pc}`);
      } else {
        console.log(`[RUNALL] → flow control, PC=${this.pc}`);
      }
    }
    console.log('[RUNALL] Program finished.');
  }
}
