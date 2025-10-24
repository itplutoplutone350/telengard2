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
    for (let i = 0; i < lines.length; i++) {
        this.lineIndexByNum.set(lines[i].num, i);
        // [DEBUG] Mappa l'indice e il numero di riga
        console.log(`[PARSE] Line ${lines[i].num} mapped to index ${i}`); 
    }
  }

  private gotoLineNumber(n: number) {
    const idx = this.lineIndexByNum.get(n);
    // [DEBUG] Log per GOTO/GOSUB
    console.log(`[GOTO/GOSUB] Attempting jump to line ${n}. Current PC: ${this.pc}`);
    
    if (idx === undefined) throw new Error(`Line ${n} not found`);
    
    this.pc = idx;
    // [DEBUG] Conferma del PC
    console.log(`[GOTO/GOSUB] PC successfully set to index ${this.pc} (Line ${n})`);
  }

  // ... (omessi metodi evalNumeric, evalString, evalCondition, execAssign, evalPrintArgs) ...
  // Questi metodi restano invariati, ma li ho omessi per brevità.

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

    // console.log('\n[evalNumeric] =========================');
    // console.log('[evalNumeric] Original expr:', expr);
    // console.log('[evalNumeric] After replacements:', e);
    try {
      const fn = new Function('runtime', `return (${e});`);
      const v = fn.call(this, this.runtime);
      // console.log('[evalNumeric] Evaluated value:', v, `(numeric=${Number(v) || 0})`);
      return Number(v) || 0;
    } catch (err) {
      console.log('[evalNumeric] Error evaluating expression:', err);
      const n = Number(e);
      return isNaN(n) ? 0 : n;
    }
  }

  evalString(expr: string): string {
    if (!expr) return '';
    // console.log(`[evalString] Original expression: "${expr}"`);
    let e = expr.trim();
    const literalMatch = e.match(/^"(.*)"$/s);
    if (literalMatch) {
      // console.log(`[evalString] Literal string detected: "${literalMatch[1]}"`);
      return literalMatch[1];
    }
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
      const val = this.stringVars.get(v.toUpperCase()) ?? '';
      // console.log(`[evalString] Replacing variable ${v}$ with "${val}"`);
      return JSON.stringify(val);
    });
    try {
      const fn = new Function('return (' + e + ');');
      const v = fn.call(this);
      // console.log(`[evalString] Evaluated result: "${v}"`);
      return String(v ?? '');
    } catch (err) {
      console.log(`[evalString] Error evaluating expression:`, err);
      return '';
    }
  }

private evalCondition(cond: string): boolean {
  if (!cond) return false;
  // console.log('[evalCondition] Original condition:', cond);

  // Normalizza operatori BASIC -> JS (<> -> !=)
  let c = cond.trim().replace(/<>/g, '!=');

  // Prima sostituiamo le variabili stringa (quelle con $)
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, name) => {
    const key = name.toUpperCase() + '$';               // IMPORTANT: include the trailing $
    const val = this.stringVars.get(key) ?? '';
    // console.log(`[evalCondition] Replace ${key} -> ${JSON.stringify(val)}`);
    return JSON.stringify(val);                         // produce a JS string literal, es. "\"A\""
  });

  // Poi sostituiamo le variabili numeriche
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
    const up = m.toUpperCase();
    if (this.numericVars.has(up)) {
      const v = this.numericVars.get(up) ?? 0;
      // console.log(`[evalCondition] Replace ${up} -> ${v}`);
      return String(v);
    }
    return m;
  });

  // Trasforma = in ==
  c = c.replace(/=/g, '==').replace(/==+/g, '==');
  c = c.replace(/<==/g, '<=').replace(/<==+/g, '<=');
  // console.log('[evalCondition] After replacements:', c);

  try {
    const fn = new Function('return (' + c + ');');
    const res = Boolean(fn.call(this));
    // console.log('[evalCondition] Evaluated result:', res);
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

    // [DEBUG] Log di ogni comando prima dell'esecuzione
    console.log(`\n[EXEC_STMT] Running line ${this.lines[this.pc].num}, Index ${this.pc}. Token: ${tok}`);

    if (tok === 'PRINT') {
        // ... (Logica PRINT) ...
        return true;
    }

    if (tok === 'INPUT') {
        // ... (Logica INPUT) ...
        return true;
    }

    if (tok === 'LET' || s.includes('=') && !s.startsWith('IF')) {
        // ... (Logica LET/ASSIGN) ...
        return this.execAssign(expr);
    }

    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      this.gotoLineNumber(n);
      // [DEBUG] GOTO cambia il PC, restituisce false
      console.log(`[FLOW_CTRL] GOTO ${n} executed. Returning false.`);
      return false; 
    }

    if (tok === 'IF') {
        // ... (Logica IF/THEN) ...
        if (cond) {
            // ... (suddivisione e loop sui subParts) ...
            for (const sp of subParts) {
                const ok = await this.execStatement(sp);
                if (!ok) {
                    // [DEBUG] Interruzione del THEN block
                    console.log(`[FLOW_CTRL] Sub-statement executed a jump/return/end. Interrupting THEN block.`);
                    return false; // Propaga il segnale di interruzione
                }
            }
        }
        return true;
    }

    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      // [DEBUG] GOSUB cambia il PC, restituisce false
      console.log(`[FLOW_CTRL] GOSUB ${n} executed. PC stack size: ${this.callStack.length}. Returning false.`);
      return false; 
    }

    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      if (ret === undefined) throw new Error('RETURN with empty stack');
      this.pc = ret;
      // [DEBUG] RETURN cambia il PC, restituisce false
      console.log(`[FLOW_CTRL] RETURN executed. PC set to index ${this.pc}. Returning false.`);
      return false; 
    }

    if (tok === 'REM') return true;
    if (tok === 'END' || tok === 'STOP') {
        console.log(`[FLOW_CTRL] END/STOP executed. Returning false.`);
        return false;
    }

    // [DEBUG] Istruzione non riconosciuta (potenziale bug se è GOSUB/GOTO)
    console.warn(`[WARNING] Unrecognized token: ${tok}. Assuming continuation (true).`);
    return true;
  }

  // ... (omessi execAssign, evalPrintArgs) ...

  async runAll(): Promise<void> {
    while (true) {
      // [DEBUG] Inizio del ciclo principale
      console.log(`\n--- RUNALL LOOP START --- PC: ${this.pc}`);

      if (this.pc < 0 || this.pc >= this.lines.length) {
          console.log('[RUNALL] Program terminated (PC out of bounds).');
          break;
      }
      const line = this.lines[this.pc];
      
      const parts: string[] = [];
      
      const firstToken = line.raw.split(/\s+/)[0].toUpperCase();
      
      // Logica di bypass IF/GOSUB/GOTO
      if (['IF', 'GOSUB', 'GOTO', 'RETURN'].includes(firstToken)) {
        parts.push(line.raw);
        console.log(`[RUNALL] Flow control line (${firstToken}). Executing entire statement.`);
      } else {
        // Logica di suddivisione ESISTENTE per comandi separati da ':'
        // ... (Logica di suddivisione) ...
        let cur = '', inq = false;
        for (let i = 0; i < line.raw.length; i++) {
          const ch = line.raw[i];
          if (ch === '"') { inq = !inq; cur += ch; continue; }
          if (ch === ':' && !inq) { parts.push(cur.trim()); cur = ''; continue; }
          cur += ch;
        }
        if (cur.trim()) parts.push(cur.trim());
      }
      
      let flowControlExecuted = false;
      for (const p of parts) {
        const ok = await this.execStatement(p);
        if (!ok) {
          flowControlExecuted = true;
          // [DEBUG] Salto/Terminazione rilevato. Interruzione del loop dei comandi.
          console.log('[RUNALL] Flow control detected (jump/end). Breaking command loop.');
          break; 
        }
      }
      
      // ✅ PUNTO CRITICO: Avanzamento di riga
      if (!flowControlExecuted) {
        this.pc++;
        // [DEBUG] Avanzamento normale
        console.log(`[RUNALL] Normal execution. PC incremented to ${this.pc}.`);
      } else {
        // [DEBUG] Salto avvenuto. PC già impostato.
        console.log('[RUNALL] PC was set by flow control. No increment needed.');
      }
    }
  }
}
