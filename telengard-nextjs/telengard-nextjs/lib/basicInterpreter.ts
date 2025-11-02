parse(source: string) {
  const raw = source.replace(/\r/g, '');
  const lines = raw.split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .map(l => {
      // Se inizia con un numero, estrai numero e testo
      const m = l.match(/^(\d+)\s+(.*)$/);
      if (m) {
        return { num: parseInt(m[1], 10), raw: m[2].trim() };
      }
      // Altrimenti, assegnagli un numero fittizio sequenziale
      return null;
    })
    .filter(Boolean) as Line[];

  lines.sort((a, b) => a.num - b.num);
  this.lines = lines;
  this.lineIndexByNum.clear();
  for (let i = 0; i < lines.length; i++) {
    this.lineIndexByNum.set(lines[i].num, i);
  }
  this.pc = 0;
}

private async execStatement(stmt: string): Promise<boolean> {
  const s = stmt.trim();
  if (!s) return true;
  const tok = s.split(/\s+/)[0].toUpperCase();
  console.log(`[DEBUG] execStatement token="${tok}" from "${s}"`);
  ...
