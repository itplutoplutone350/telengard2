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

  // La proprietà 'inputResolver' accetta esplicitamente null.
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
      console.log(`[PARSE] Line ${lines[i].num} mapped to index ${i}`);
    }
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    console.log(`[GOTO/GOSUB] Attempting jump to line ${n}. Current PC: ${this.pc}`);
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    this.pc = idx;
    console.log(`[GOTO/GOSUB] PC successfully set to index ${this.pc} (Line ${n})`);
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

    console.log('[evalCondition] Original condition:', cond);

    // normalize <> -> !=
    let c = cond.trim().replace(/<>/g, '!=');

    // Replace string vars first (capturing name then adding $)
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, name) => {
      const key = name.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
      console.log(`[evalCondition] Replace ${key} -> ${JSON.stringify(val)}`);
      return JSON.stringify(val);
    });

    // Replace numeric variables
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) {
        const v = this.numericVars.get(up) ?? 0;
        console.log(`[evalCondition] Replace ${up} -> ${v}`);
        return String(v);
      }
      return m;
    });

    // Replace single = with == (avoid turning <= or >= into <==)
    c = c.replace(/([^<>=!])=([^=])/g, (_m, a, b) => `${a}==${b}`);
    // cleanup possible accidental chain of ==
    c = c.replace(/==+/g, '==');

    console.log('[evalCondition] After replacements:', c);

    try {
      const fn = new Function('return (' + c + ');');
      const res = Boolean(fn.call(this));
      console.log('[evalCondition] Evaluated result:', res);
      return res;
    } catch (err) {
      console.warn('[evalCondition] Error evaluating:', c, err);
      return false;
    }
  }

  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();

    const currentLine = this.lines[this.pc]?.num ?? 'N/A';
    console.log(`\n[EXEC_STMT] Running line ${currentLine}, Index ${this.pc}. Token: ${tok}. Statement: "${s}"`);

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

      await new Promise<void>((resolve) => {
        const resolverFunction = (val: string) => {
          if (varName.endsWith('$')) {
            const strVal = val.trim().replace(/^"(.*)"$/, '$1');
            this.stringVars.set(varName.toUpperCase(), strVal);
          } else {
            const numVal = Number(val) || 0;
            this.numericVars.set(varName.toUpperCase(), numVal);
          }
          resolve();
          this.setInputResolver(null);
        };

        this.setInputResolver(resolverFunction);
        // print prompt (keeps current behavior)
        if (prompt) this.io.print(prompt);
        else this.io.print('');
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
      console.log(`[FLOW_CTRL] GOTO ${n} executed.`);
      return false; // signal to runAll that PC was set explicitly
    }

    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
      if (!m) return true;
      const condExpr = m[1].trim();
      const thenPart = m[2].trim();
      console.log('[IF] Parsing statement:', s);
      console.log('[IF] Condition expression:', condExpr);
      console.log('[IF] THEN part:', thenPart);



private async execStatement(stmt: string): Promise<boolean> {
  const s = stmt.trim();
  if (!s) return true;
  const tok = s.split(/\s+/)[0].toUpperCase();
  const currentLine = this.lines[this.pc]?.num ?? 'N/A';
  console.log(`\n[EXEC_STMT] Line ${currentLine} | Token: ${tok} | "${s}"`);

  // ---------- PRINT ----------
  if (tok === 'PRINT') {
    const rest = s.substring(5).trim();
    const out = this.evalPrintArgs(rest);
    this.io.print(out);
    return true;
  }

  // ---------- INPUT ----------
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

  // ---------- LET / assignment ----------
  if (tok === 'LET' || (s.includes('=') && !s.startsWith('IF'))) {
    const m = s.match(/^LET\s+(.+)$/i);
    const expr = m ? m[1] : s;
    return this.execAssign(expr);
  }

  // ---------- GOTO ----------
  if (tok === 'GOTO') {
    const n = Number(s.substring(4).trim());
    this.gotoLineNumber(n);
    return false;
  }

  // ---------- GOSUB ----------
  if (tok === 'GOSUB') {
    const n = Number(s.substring(6).trim());
    this.callStack.push(this.pc + 1);
    this.gotoLineNumber(n);
    return false;
  }

  // ---------- RETURN ----------
  if (tok === 'RETURN') {
    const ret = this.callStack.pop();
    if (ret === undefined) throw new Error('RETURN without GOSUB');
    this.pc = ret;
    return false;
  }

  // ---------- IF ... THEN ----------
  if (tok === 'IF') {
    const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
    if (!m) return true;

    const condExpr = m[1].trim();
    const thenPart = m[2].trim();
    const cond = this.evalCondition(condExpr);
    console.log(`[IF] ${condExpr} → ${cond}`);

    if (cond) {
      // supporta THEN con più istruzioni separate da :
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
        if (!ok) return false; // interrompe in caso di GOTO, RETURN, END...
      }
    }
    return true;
  }

  // ---------- END / STOP ----------
  if (tok === 'END' || tok === 'STOP') return false;

  // ---------- REM ----------
  if (tok === 'REM') return true;

  // ---------- default ----------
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
      if (p.startsWith('"')) val = this.evalString(p);
      else if (p.endsWith('$')) val = this.stringVars.get(p.toUpperCase()) ?? '';
      else {
        // numeric variable or expression
        const numVal = this.numericVars.get(p.toUpperCase());
        if (numVal !== undefined) val = String(numVal);
        else val = String(this.evalNumeric(p));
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
    if (this.pc < 0 || this.pc >= this.lines.length) {
      console.log('[RUNALL] Program ended (PC out of range)');
      break;
    }

    const line = this.lines[this.pc];
    console.log(`\n[RUNALL] Executing line ${line.num}: ${line.raw}`);

    const parts: string[] = [];
    let cur = '', inq = false;

    // NON splittare le righe IF, altrimenti si rompe il THEN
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

    let flow = false;

    for (const p of parts) {
      const ok = await this.execStatement(p);
      if (!ok) {
        flow = true;
        break; // es. RETURN / GOTO / END
      }
    }

    if (!flow) {
      this.pc++;
    } else {
      // GOTO / GOSUB / RETURN hanno già impostato PC
    }
  }

  console.log('[RUNALL] Program finished.');
}


}
