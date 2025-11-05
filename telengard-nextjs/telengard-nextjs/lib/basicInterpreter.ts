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
    this.io && this.io.debug?.(`[GOTO] set PC -> index ${idx} (line ${n})`);
  }

  // -----------------------
  // Numeric evaluation
  // -----------------------
  evalNumeric(expr: string): number {
    if (!expr) return 0;
    let e = expr.trim();

    // RND(x): if x <= 1 return float in [0,1), else integer 0..x-1 (keeps your interpreter convention)
    e = e.replace(/RND\s*\(([^)]*)\)/gi, (_m, arg) => {
      const val = this.evalNumeric(arg);
      if (val <= 1) {
        const r = this.runtime.rnd();
        console.log(`[RND] RND(${val}) => ${r} (float)`);
        return String(r);
      }
      const ri = Math.floor(this.runtime.rnd() * val);
      console.log(`[RND] RND(${val}) => ${ri} (int)`);
      return String(ri);
    });

    // INT(x)
    e = e.replace(/INT\s*\(([^)]*)\)/gi, (_m, arg) => String(Math.floor(this.evalNumeric(arg))));

    // PEEK(x) and USR(x) usage as function calls (evaluate inner args)
    e = e.replace(/PEEK\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.peek(${Math.floor(this.evalNumeric(arg))})`);
    e = e.replace(/USR\s*\(([^)]*)\)/gi, (_m, arg) => `this.runtime.usr(${Math.floor(this.evalNumeric(arg))})`);

    // Replace numeric variables (bare identifiers)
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
    } catch (err) {
      // fallback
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

    // Literal string "..."
    const literal = e.match(/^"(.*)"$/s);
    if (literal) return literal[1];

    // Replace string variables like NAME$ with their JSON value so expressions like "HAIL " + N$ work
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
  // Condition evaluator (supports string vars with $ and numeric vars)
  // -----------------------
  private evalCondition(cond: string): boolean {
    if (!cond) return false;
    let c = cond.trim().replace(/<>/g, '!=');

    // Replace string vars first (NAME$ => "value")
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\$/g, (_m, name) => {
      const key = name.toUpperCase() + '$';
      const val = this.stringVars.get(key) ?? '';
      return JSON.stringify(val);
    });

    // Replace numeric vars (bare identifiers)
    c = c.replace(/\b([A-Za-z][A-Za-z0-9_]*)\b/g, (m) => {
      const up = m.toUpperCase();
      if (this.numericVars.has(up)) return String(this.numericVars.get(up));
      return m;
    });

    // Replace single = with == but avoid <= >= !=
    c = c.replace(/([^<>=!])=([^=])/g, (_m, a, b) => `${a}==${b}`);
    c = c.replace(/==+/g, '==');

    try {
      const fn = new Function('return (' + c + ');');
      return Boolean(fn.call(this));
    } catch (err) {
      console.warn('[evalCondition] Error evaluating:', c, err);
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
      console.log(`[ASSIGN] ${name} = "${v}"`);
    } else {
      const v = this.evalNumeric(rhs);
      this.numericVars.set(name, v);
      console.log(`[ASSIGN] ${name} = ${v}`);
    }
    return true;
  }

  // -----------------------
  // PRINT args
  // -----------------------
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
  // Execute a single statement
  // Return: true = continue sequentially (pc++), false = flow control changed pc (GOTO/GOSUB/RETURN/NEXT) or program ended
  // -----------------------
  private async execStatement(stmt: string): Promise<boolean> {
    const s = stmt.trim();
    if (!s) return true;
    const tok = s.split(/\s+/)[0].toUpperCase();

    console.log(`[EXEC] PC=${this.pc} Line=${this.lines[this.pc]?.num ?? 'N/A'} TOK=${tok} STMT="${s}"`);
    this.io && this.io.debug?.(`[EXEC] PC=${this.pc} TOK=${tok} STMT="${s}"`);

    // LET / assignment (also bare assignments but not FOR and not IF)
    if (tok === 'LET' || (s.includes('=') && !s.startsWith('IF') && !s.startsWith('FOR'))) {
      const m = s.match(/^LET\s+(.+)$/i);
      const expr = m ? m[1] : s;
      return this.execAssign(expr);
    }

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
        if (prompt) this.io.print(prompt);
        else this.io.print('');
      });
      return true;
    }

    // GOTO
    if (tok === 'GOTO') {
      const n = Number(s.substring(4).trim());
      console.log(`[EXEC] GOTO ${n}`);
      this.gotoLineNumber(n);
      return false;
    }

    // GOSUB
    if (tok === 'GOSUB') {
      const n = Number(s.substring(6).trim());
      console.log(`[EXEC] GOSUB ${n} (push return index ${this.pc + 1})`);
      this.callStack.push(this.pc + 1);
      this.gotoLineNumber(n);
      return false;
    }

    // RETURN
    if (tok === 'RETURN') {
      const ret = this.callStack.pop();
      if (ret === undefined) throw new Error('RETURN without GOSUB');
      console.log(`[EXEC] RETURN -> index ${ret}`);
      this.pc = ret;
      return false;
    }

    // FOR ... TO ... [STEP]
    if (tok === 'FOR') {
      // example: FOR I = 1 TO 10 STEP 2
      console.log(`[FOR] parsing: "${s}"`);
      const m = s.match(/^FOR\s+([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^:]+?)\s+TO\s+([^:]+?)(?:\s+STEP\s+([^:]+))?$/i);
      console.log(`[FOR] match? ${m ? 'yes' : 'no'}`);
      if (!m) throw new Error('Bad FOR syntax: ' + s);
      const varName = m[1].toUpperCase();
      const start = this.evalNumeric(m[2]);
      const end = this.evalNumeric(m[3]);
      const step = m[4] ? this.evalNumeric(m[4]) : 1;
      this.io.print(m[0]);
      this.io.print(m[1]);
      // set initial value
      this.numericVars.set(varName, start);
     
  const ctx: ForContext = { varName, end, step, returnLineIdx: this.pc };

  this.io.print(`[FOR]  var=${varName}, start=${start}, end=${end}, step=${step}, returnLineIdx=${ctx.returnLineIdx}`);
  console.log("[FOR] before push: pc =", this.pc, "type=", typeof this.pc);
console.log("[FOR] forStack defined?", Array.isArray(this.forStack));
console.log("[FOR] ctx =", JSON.stringify(ctx));
  //this.forStack.push(ctx);
  this.io.print(`[FOR] Stack length: ${this.forStack.length}`);

      //push context: store index of the FOR line so NEXT can jump back
      //const ctx: ForContext = { varName, end, step, returnLineIdx: this.pc };
      //this.forStack.push(ctx);
      //const idxpre=`${ctx.returnLineIdx}`;
      //this.io.print(idxpre);
      //console.log(`[FOR] pushed context: var=${varName} start=${start} end=${end} step=${step}`);
      //this.io && this.io.debug?.(`[FOR] pushed ${varName} start=${start} end=${end} step=${step} idx=${ctx.returnLineIdx}`);

      return true; // continue to next sequential line after FOR
    }

    // NEXT [var]
    if (tok === 'NEXT') {
      console.log(`[NEXT] statement: "${s}"`);
      const maybeVar = s.split(/\s+/)[1];
      const varName = maybeVar ? maybeVar.toUpperCase() : (this.forStack.length ? this.forStack[this.forStack.length - 1].varName : undefined);
      if (!varName) throw new Error('NEXT without FOR or variable: ' + s);

      // find the last matching ForContext from the stack
      let foundIndex = -1;
      for (let i = this.forStack.length - 1; i >= 0; i--) {
        if (this.forStack[i].varName === varName) { foundIndex = i; break; }
      }
      if (foundIndex === -1) throw new Error('NEXT without matching FOR: ' + s);

      const loop = this.forStack[foundIndex];
      const prevVal = this.numericVars.get(varName) ?? 0;
      const newVal = prevVal + loop.step;
      this.numericVars.set(varName, newVal);

      console.log(`[NEXT] var=${varName} prev=${prevVal} step=${loop.step} new=${newVal} end=${loop.end} (stackDepth=${this.forStack.length})`);
      this.io && this.io.debug?.(`[NEXT] var=${varName} prev=${prevVal} step=${loop.step} new=${newVal}`);

      const continueLoop = loop.step > 0 ? newVal <= loop.end : newVal >= loop.end;
      if (continueLoop) {
        // jump back to the FOR line's next instruction: we set PC to the line index of FOR,
        // but execStatement will return false to indicate flow change so runAll will not pc++.
        this.pc = loop.returnLineIdx;
        console.log(`[NEXT] continuing loop -> set PC to returnLineIdx ${loop.returnLineIdx} (line ${this.lines[loop.returnLineIdx]?.num})`);
        this.io && this.io.debug?.(`[NEXT] continuing loop var=${varName} pc=${this.pc}`);
        return false;
      } else {
        // end loop: remove the context (may be nested => remove by index)
        this.forStack.splice(foundIndex, 1);
        console.log(`[NEXT] loop finished for ${varName}, popped context. Remaining stack depth=${this.forStack.length}`);
        this.io && this.io.debug?.(`[NEXT] finished ${varName}`);
        return true;
      }
    }

    // IF ... THEN ...  (supports THEN with multiple statements separated by :)
    if (tok === 'IF') {
      const m = s.match(/^IF\s+(.+?)\s+THEN\s+(.*)$/i);
      if (!m) return true;
      const condExpr = m[1].trim();
      const thenPart = m[2].trim();
      const cond = this.evalCondition(condExpr);
      console.log(`[IF] ${condExpr} => ${cond}`);
      if (cond) {
        // split thenPart by ':' but respect quotes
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
            // propagate flow control
            return false;
          }
        }
      }
      return true;
    }

    if (tok === 'END' || tok === 'STOP') return false;
    if (tok === 'REM') return true;

    // unknown token - ignore
    console.warn(`[WARN] Unknown token: ${tok} (stmt="${s}")`);
    return true;
  }

  // -----------------------
  // Main loop
  // -----------------------
  async runAll(): Promise<void> {
    while (true) {
      if (this.pc < 0 || this.pc >= this.lines.length) break;
      const line = this.lines[this.pc];

      // split line into statements separated by ':' but keep IF whole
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

      console.log(`\n[RUNALL] PC=${this.pc} Line=${line.num} parts=${parts.length} -> ${JSON.stringify(parts)}`);
      this.io && this.io.debug?.(`[RUNALL] PC=${this.pc} Line=${line.num}`);

      let jumped = false;
      for (const p of parts) {
        const ok = await this.execStatement(p);
        if (!ok) {
          jumped = true;
          console.log(`[RUNALL] flow control from stmt "${p}" (pc now = ${this.pc})`);
          break;
        }
      }

      if (!jumped) {
        this.pc++;
      } else {
        // if flow-control happened, PC already was set by the statement (GOTO/GOSUB/RETURN/NEXT)
        // loop will re-enter with the new this.pc
      }
    }
    console.log('[RUNALL] Program finished.');
  }
}
