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
    e = e.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, v) => {
      const val = this.stringVars.get(v.toUpperCase()) ?? '';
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

  // Normalizza operatori BASIC -> JS (<> -> !=)
  let c = cond.trim().replace(/<>/g, '!=');

  // Prima sostituiamo le variabili stringa (quelle con $)
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (m, name) => {
    const key = name.toUpperCase() + '$';
    const val = this.stringVars.get(key) ?? '';
    return JSON.stringify(val);
  });

  // Poi sostituiamo le variabili numeriche
  c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
    const up = m.toUpperCase();
    if (this.numericVars.has(up)) {
      const v = this.numericVars.get(up) ?? 0;
      return String(v);
    }
    return m;
  });

  // Trasforma = in ==
  c = c.replace(/=/g, '==').replace(/==+/g, '==');
  c = c.replace(/<==/g, '<=').replace(/<==+/g, '<=');

  try {
    const fn = new Function('return (' + c + ');');
    const res = Boolean(fn.call(this));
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
      
      // Crea una Promise per mettere in pausa l'interprete
      await new Promise<void>((resolve) => {
        
        // 1. Definisce la funzione che processerà e sbloccherà l'input
        const resolverFunction = (val: string) => {
          
          // Assegna il valore alla variabile (N$ o A$)
          if (varName.endsWith('$')) {
            const strVal = val.trim().replace(/^"(.*)"$/, '$1');
            this.stringVars.set(varName.toUpperCase(), strVal);
          } else {
            const numVal = Number(val) || 0;
            this.numericVars.set(varName.toUpperCase(), numVal);
          }
          
          // 2. Risolve la Promise, sbloccando l'await
          resolve(); 
          
          // 3. ✅ CRITICO: Azzera il resolver per permettere al prossimo INPUT di funzionare
          this.setInputResolver(null); 
        };
        
        // 4. Imposta il resolver globale che verrà chiamato dall'ambiente esterno (io)
        this.setInputResolver(resolverFunction); 
        
        // 5. Richiedi l'input all'utente (visualizza il prompt)
        //    (Uso this.io.print come da tuo codice, presumendo che this.io.input sia solo per l'evento)
        //    Se this.io.input(prompt) deve ANCHE mostrare il prompt, modificalo di conseguenza.
        this.io.print(prompt); 
      });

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
      // [DEBUG] GOTO cambia il PC, restituisce false
      console.log(`[FLOW_CTRL] GOTO ${n} executed. Returning false.`);
      return false; 
    }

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

    // [DEBUG] Istruzione non riconosciuta
    console.warn(`[WARNING] Unrecognized token: ${tok}. Statement: "${s}". Assuming continuation (true).`);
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
      else val = String(this.numericVars.get(p.toUpperCase()) ?? this.evalNumeric(p));
      out.push(val);
    }
    const finalOut = out.join(' ');
    return finalOut;
  }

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
