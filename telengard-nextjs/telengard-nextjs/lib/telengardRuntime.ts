export type RuntimeIO = {
  print: (line: string) => void;
  input: (prompt?: string) => Promise<string> | string;
  debug?: (msg: string) => void;
};

export class TelengardRuntime {
  mem: Uint16Array;
  io: RuntimeIO;
  _seed: number;

  static readonly LG = 1536;
  static readonly FNUP = 1698;
  static readonly FNLF = 1718;
  static readonly FNS = 1680;
  static readonly GTCHR = 16000;
  static readonly RHITS = 20260;
  static readonly RSPLL = 20250;
  static readonly RSTAT = 20300;

  constructor(io: RuntimeIO, seed = Date.now() & 0x7fffffff) {
    this.io = io;
    this._seed = seed | 0;
    this.mem = new Uint16Array(65536);
    console.log(`[TelengardRuntime] Initialized with seed=${this._seed}`);
  }

  // === Improved RND function ===
  rnd(max?: number): number {
    this._seed = (this._seed * 1664525 + 1013904223) & 0x7fffffff;
    const r = (this._seed & 0xfffffff) / 0x10000000; // float in [0,1)
    console.log(`[RND] raw=${r}, max=${max}`);
    if (max === undefined || max === null) return r;
    const n = Number(max);
    if (isNaN(n) || n <= 0) return r;
    const result = Math.floor(r * n) + 1;
    console.log(`[RND] result=${result}`);
    return result;
  }

  peek(addr: number) {
    addr = addr | 0;
    if (addr < 0 || addr >= this.mem.length) return 0;
    const val = this.mem[addr];
    console.log(`[PEEK] @${addr} = ${val}`);
    return val;
  }

  poke(addr: number, val: number) {
    addr = addr | 0;
    val = val | 0;
    if (addr < 0 || addr >= this.mem.length) return;
    this.mem[addr] = val & 0xffff;
    console.log(`[POKE] @${addr} = ${val}`);
  }

  private cellHashFromQ(Q: number): number {
    let v = (Q | 0) >>> 0;
    v = (v ^ (v << 5) ^ (v >>> 7)) >>> 0;
    v = (v * 2654435761) >>> 0;
    v = (v ^ (v >>> 11) ^ (v << 3)) >>> 0;
    return v & 0xffff;
  }

  cellFromCoords(x: number, y: number, z: number) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const Q = ((X * 16907) + (Y * 14057) + (Z * 11621) + (X * 14057) + (Y * 11621) + (Z * 16907)) | 0;
    const h = this.cellHashFromQ(Q);
    const upperByte = (h >>> 8) & 0xff;
    const upperWallBits = (h & 0x03);
    const leftWallBits = ((h >>> 2) & 0x03);
    const cell = (upperByte << 8) | (leftWallBits << 2) | upperWallBits;
    return cell & 0xffff;
  }

  private getUpperWallBitsFromCell(cell: number) {
    return cell & 0x03;
  }
  private getLeftWallBitsFromCell(cell: number) {
    return (cell >>> 2) & 0x03;
  }
  private getUpperByteFromCell(cell: number) {
    return (cell >>> 8) & 0xff;
  }

  usr(...args: any[]): number {
    console.log(`[USR] args=${JSON.stringify(args)}`);
    if (!args || args.length === 0) return 0;
    const code = Number(args[0]) | 0;

    if (code === TelengardRuntime.LG) {
      const mode = Number(args[1] ?? 0) | 0;
      const Q = Number(args[2] ?? 0) | 0;
      const extra = Number(args[3] ?? 0) | 0;
      const h = this.cellHashFromQ(Q);
      let out = (h & 0xff);
      out = (out + ((extra & 0xff) ^ ((h >>> 8) & 0xff))) & 0xff;
      console.log(`[USR LG] out=${out}`);
      return out;
    }

    if (code === TelengardRuntime.FNS) {
      const HI = Number(args[1] ?? 0) | 0;
      return HI & 0xff;
    }

    if (code === TelengardRuntime.FNUP) {
      const arg = args[1] ?? 0;
      const val = Number(arg) | 0;
      const cell = val & 0xffff;
      const res = this.getUpperWallBitsFromCell(cell);
      console.log(`[USR FNUP] ${res}`);
      return res;
    }

    if (code === TelengardRuntime.FNLF) {
      const arg = args[1] ?? 0;
      const val = Number(arg) | 0;
      const cell = val & 0xffff;
      const res = this.getLeftWallBitsFromCell(cell);
      console.log(`[USR FNLF] ${res}`);
      return res;
    }

    if (code === TelengardRuntime.GTCHR) {
      const r = this.io.input('');
      if (typeof r === 'string') {
        const cc = r.length ? r.charCodeAt(0) : 0;
        this.poke(1000, cc);
        console.log(`[GTCHR] read char=${cc}`);
        return cc;
      }
      this.io.debug?.('GTCHR returned a Promise - expected immediate string in this callsite');
      return 0;
    }

    if (code === TelengardRuntime.RSTAT) {
      this.io.print('[RSTAT] (request to refresh player stats)');
      return 0;
    }

    return 0;
  }

  // === Math helpers ===
  int(x: number) { console.log(`[INT](${x})`); return Math.floor(x); }
  abs(x: number) { console.log(`[ABS](${x})`); return Math.abs(x); }
  sgn(x: number) { console.log(`[SGN](${x})`); return x > 0 ? 1 : x < 0 ? -1 : 0; }
  sin(x: number) { console.log(`[SIN](${x})`); return Math.sin(x); }
  cos(x: number) { console.log(`[COS](${x})`); return Math.cos(x); }
  tan(x: number) { console.log(`[TAN](${x})`); return Math.tan(x); }
  sqr(x: number) { console.log(`[SQR](${x})`); return Math.sqrt(x); }
  log(x: number) { console.log(`[LOG](${x})`); return Math.log(x); }
  exp(x: number) { console.log(`[EXP](${x})`); return Math.exp(x); }
}
