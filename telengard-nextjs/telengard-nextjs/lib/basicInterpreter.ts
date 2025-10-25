// ... (codice precedente, inclusa la corretta definizione di evalCondition) ...

  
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

    // Blocco INPUT corretto con logica Promise e reset del resolver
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
        
        // Definisce la funzione che verrà chiamata dall'esterno (io)
        const resolverFunction = (val: string) => {
          
          // Assegna il valore alla variabile
          if (varName.endsWith('$')) {
            const strVal = val.trim().replace(/^"(.*)"$/, '$1');
            this.stringVars.set(varName.toUpperCase(), strVal);
          } else {
            const numVal = Number(val) || 0;
            this.numericVars.set(varName.toUpperCase(), numVal);
          }
          
          // Risolve la Promise, sbloccando l'await
          resolve(); 
          
          // Azzeramento CRITICO: permette al prossimo INPUT di impostare il suo resolver
          this.setInputResolver(null); 
        };
        
        // Imposta il resolver globale (che l'ambiente esterno userà)
        this.setInputResolver(resolverFunction); 
        
        // Visualizza il prompt per l'utente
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
                    // [DEBUG] Interruzione del THEN block (salto/END/RETURN)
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
  } // <--- ✅ GRAFFA DI CHIUSURA AGGIUNTA QUI
// ... (il resto della classe continua) ...
