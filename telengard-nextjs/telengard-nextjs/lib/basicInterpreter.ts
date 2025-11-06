// -----------------------
// FOR ... TO ... [STEP]
// -----------------------
if (tok === 'FOR') {
  console.log(`[FOR] parsing: "${s}"`);
  const m = s.match(/^FOR\s+([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^:]+?)\s+TO\s+([^:]+?)(?:\s+STEP\s+([^:]+))?$/i);
  if (!m) throw new Error('Bad FOR syntax: ' + s);

  const varName = m[1].toUpperCase();
  const start = this.evalNumeric(m[2]);
  const end = this.evalNumeric(m[3]);
  const step = m[4] ? this.evalNumeric(m[4]) : 1;

  console.log(`[FOR] var=${varName}, start=${start}, end=${end}, step=${step}, pc=${this.pc}`);

  // 🔹 verifica se il contesto FOR è già presente (cioè siamo rientrati dopo un NEXT)
  const existing = [...this.forStack].reverse().find(f => f.varName === varName);
  if (existing) {
    console.log(`[FOR] re-enter existing loop for ${varName} (skip push)`);
    return true; // non creare un nuovo contesto
  }

  // imposta la variabile iniziale
  this.numericVars.set(varName, start);

  // registra il contesto FOR nello stack
  const ctx: ForContext = { varName, end, step, returnLineIdx: this.pc };
  this.forStack.push(ctx);

  console.log(`[FOR] PUSH -> ${JSON.stringify(ctx)} (stackDepth=${this.forStack.length})`);
  return true; // continua con la prossima riga
}

// -----------------------
// NEXT [var]
// -----------------------
if (tok === 'NEXT') {
  console.log(`[NEXT] statement: "${s}"`);
  const maybeVar = s.split(/\s+/)[1];
  const varName = maybeVar ? maybeVar.toUpperCase() : (this.forStack.length ? this.forStack[this.forStack.length - 1].varName : undefined);
  if (!varName) throw new Error('NEXT without FOR or variable: ' + s);

  // trova il contesto FOR corrispondente (partendo dal fondo)
  let foundIndex = -1;
  for (let i = this.forStack.length - 1; i >= 0; i--) {
    if (this.forStack[i].varName === varName) { foundIndex = i; break; }
  }
  if (foundIndex === -1) throw new Error('NEXT without matching FOR: ' + s);

  const loop = this.forStack[foundIndex];
  const curVal = (this.numericVars.get(varName) ?? 0) + loop.step;
  this.numericVars.set(varName, curVal);

  const continueLoop = loop.step > 0 ? curVal <= loop.end : curVal >= loop.end;

  console.log(`[NEXT] var=${varName} prev=${curVal - loop.step} step=${loop.step} new=${curVal} end=${loop.end} (stackDepth=${this.forStack.length})`);

  if (continueLoop) {
    console.log(`[NEXT] continuing loop -> set PC to returnLineIdx ${loop.returnLineIdx} (line ${this.lines[loop.returnLineIdx].num})`);
    this.pc = loop.returnLineIdx;
    return false; // interrompe runAll e riporta il controllo al FOR
  } else {
    console.log(`[NEXT] loop finished for ${varName}, popping context`);
    this.forStack.splice(foundIndex, 1); // rimuove il contesto completato
    return true; // continua normalmente
  }
}
