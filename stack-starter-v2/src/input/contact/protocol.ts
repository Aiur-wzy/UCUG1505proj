export type Packet = { kind: 'READY'; nonce: string; ms: number; channels?: number } |
  { kind: 'EDGE' | 'STATE'; nonce: string; seq: number; ms: number; channel: number; down: boolean };
const uint = (s: string) => /^\d+$/.test(s) && Number(s) <= 0xffffffff;
export function parseLine(line: string): Packet | null {
  const p = line.trim().split(/\s+/);
  if (p[0] !== 'CC1' || !/^[a-zA-Z0-9-]{1,40}$/.test(p[2] ?? '')) return null;
  if (p[1] === 'READY' && p.length === 5 && ['1', '2'].includes(p[3]) && uint(p[4])) return { kind: 'READY', nonce: p[2], ms: +p[4], channels: +p[3] };
  if (!['EDGE', 'STATE'].includes(p[1]) || p.length !== 7 || !p.slice(3, 6).every(uint) || !['0', '1'].includes(p[5])) return null;
  if (!(p[1] === 'EDGE' ? ['DOWN', 'UP'] : ['0', '1']).includes(p[6])) return null;
  return { kind: p[1] as 'EDGE' | 'STATE', nonce: p[2], seq: +p[3], ms: +p[4], channel: +p[5], down: ['DOWN', '1'].includes(p[6]) };
}
/** The installed bridge sends one integer byte per JSON message. */
export class LineDecoder {
  private line = ''; private overflow = false;
  reset(): void { this.line = ''; this.overflow = false; }
  byte(value: unknown): string | null {
    if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 127) throw new Error('Invalid ASCII byte');
    if (value === 10) { const line = this.overflow ? null : this.line; this.reset(); return line; }
    if (value === 13) return null;
    if (this.line.length >= 128) { this.overflow = true; return null; }
    this.line += String.fromCharCode(Number(value)); return null;
  }
}
