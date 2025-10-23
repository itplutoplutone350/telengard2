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

    // sostituisci RND(x)
    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg);
      const r = Math.floor(this.runtime.rnd() * val) || 0;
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

    console.log('\n[evalNumeric] =========================');
    console.log('[evalNumeric] Original expr:', expr);
    console.log('[evalNumeric] After replacements:', e);
    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      console.log('[evalNumeric] Evaluated value:', v, `(numeric=${Number(v) || 0})`);
      return Number(v) || 0;
    } catch (err) {
      console.log('[evalNumeric] Error evaluating expression:', err);
      const n = Number(e);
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

  // Normalizza operatori BASIC -> JS (<> -> !=)
  let c = cond.trim().replace(/<>/g, '!=');

  // Prima sostituiamo le variabili stringa (quelle con $)
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, name) => {
    const key = name.toUpperCase() + '$';               // IMPORTANT: include the trailing $
    const val = this.stringVars.get(key) ?? '';
    console.log(`[evalCondition] Replace ${key} -> ${JSON.stringify(val)}`);
    return JSON.stringify(val);                         // produce a JS string literal, es. "\"A\""
  });

  // Poi sostituiamo le variabili numeriche
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
    const up = m.toUpperCase();
    if (this.numericVars.has(up)) {
      const v = this.numericVars.get(up) ?? 0;
      console.log(`[evalCondition] Replace ${up} -> ${v}`);
      return String(v);
    }
    return m;
  });

  // Trasforma = in ==
  c = c.replace(/=/g, '==').replace(/==+/g, '==');
  c = c.replace(/<==/g, '<=').replace(/<==+/g, '<=');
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

    if (tok === 'LET' || s.includes('=') && !s.startsWith('IF')) {
      const m = s.match(/^LET\s+(.+)$/i);
      const expr = m ? m[1] : s;
      return this.execAssign(expr);
    }

    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      return true;
    }

    // 🔹 NUOVA VERSIONE DELL'IF COMPLETA
    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+)\s+THEN\s+(.*)$/i);
      if (!m) return true;

      const condExpr = m[1].trim();
      const thenPart = m[2].trim();
      console.log('[IF] Parsing statement:', s);
      console.log('[IF] Condition expression:', condExpr);
      console.log('[IF] THEN part:', thenPart);

      const cond = this.evalCondition(condExpr);
      console.log('[IF] Condition result:', cond);

      if (cond) {
        console.log('[IF] TRUE → executing THEN block');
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
          await this.execStatement(sp);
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
      else val = String(this.numericVars.get(p.toUpperCase()) ?? this.evalNumeric(p));
      out.push(val);
    }
    const finalOut = out.join(' ');
    return finalOut;
  }



async runAll(): Promise<void> {
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) break;
      const line = this.lines[this.pc];
      
      const parts: string[] = [];
      
      // Estrai il primo token per decidere se bypassare la suddivisione
      const firstToken = line.raw.split(/\s+/)[0].toUpperCase();
      
      // ✅ NUOVA LOGICA: Se la riga inizia con IF, GOSUB, FOR, GOTO (o altri comandi 
      //    che gestiscono la sequenza), prendi l'intera riga come un unico comando.
      //    Questo impedisce che vengano eseguiti comandi multipli sulla stessa riga
      //    dopo l'IF se la condizione è falsa.
      if (['IF', 'GOSUB', 'GOTO'].includes(firstToken)) {
        parts.push(line.raw);
      } else {
        // Logica di suddivisione ESISTENTE per comandi separati da ':'
        let cur = '', inq = false;
        for (let i = 0; i < line.raw.length; i++) {
          const ch = line.raw[i];
          if (ch === '"') { inq = !inq; cur += ch; continue; }
          if (ch === ':' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
          cur += ch;
        }
        if (cur.trim()) parts.push(cur.trim());
      }
      
      for (const p of parts) {
        const ok = await this.execStatement(p);
        if (!ok) return; // Se execStatement restituisce 'false' (es. END/STOP), ferma tutto
      }
      this.pc++;
    }
  }


}
