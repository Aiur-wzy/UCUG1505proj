import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bridgeTransport, VirtualTransport } from '../../src/input/contact/transport';
import { LineDecoder, parseLine } from '../../src/input/contact/protocol';
class Socket {
  static OPEN = 1; static instance: Socket;
  readyState = 1; sent: unknown[] = []; closed = false;
  onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(readonly url: string) { Socket.instance = this; }
  send(data: string): void { this.sent.push(JSON.parse(data)); }
  close(): void { this.closed = true; }
  message(data: unknown): void { this.onmessage?.({ data: JSON.stringify(data) }); }
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('WebSocket', Socket); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('uses the existing bridge envelopes and awaits bounded close acknowledgement', async () => {
  const messages: unknown[] = [], opened = vi.fn(), failed = vi.fn();
  const t = bridgeTransport(m => messages.push(m), failed, opened), s = Socket.instance;
  expect(s.url).toBe('ws://127.0.0.1:8081'); s.onopen?.(); expect(opened).toHaveBeenCalledOnce();
  t.send({ method: 'list', data: {} }); t.send({ method: 'openserial', data: { serialport: 'COM_TEST', serialoptions: { baudRate: 9600 } } });
  for (const method of ['list', 'openserial', 'data', 'write', 'error', 'close']) s.message({ method, data: method === 'data' ? 67 : {} });
  expect(messages).toHaveLength(6); expect(s.sent).toHaveLength(2);
  const closing = t.close(); expect(s.closed).toBe(false); expect(s.sent.at(-1)).toEqual({ method: 'close', data: {} }); s.message({ method: 'close', data: {} }); await closing; expect(s.closed).toBe(true); expect(messages).toHaveLength(6);
});
it('times out close and rejects oversized or malformed JSON separately from serial data', async () => {
  const failed = vi.fn(), receive = vi.fn(); const t = bridgeTransport(receive, failed, vi.fn()), s = Socket.instance;
  s.onmessage?.({ data: 'x'.repeat(8193) }); s.onmessage?.({ data: '{' }); expect(failed).toHaveBeenCalledTimes(2); expect(receive).not.toHaveBeenCalled();
  const closing = t.close(); await vi.advanceTimersByTimeAsync(500); await closing; expect(s.closed).toBe(true);
});
it('virtual list/open/HELLO/bytes use the production parser, and close stops heartbeats', async () => {
  const decoder = new LineDecoder(), packets: unknown[] = [], envelopes: string[] = [];
  const v = new VirtualTransport(raw => { const m = raw as { method: string; data: unknown }; envelopes.push(m.method); if (m.method === 'data') { const line = decoder.byte(m.data); if (line !== null) packets.push(parseLine(line)); } });
  v.send({ method: 'list' }); v.send({ method: 'openserial' }); v.send({ method: 'write', data: 'CC1 HELLO test-nonce\n' });
  expect(envelopes).toContain('openserial'); expect(packets[0]).toMatchObject({ kind: 'READY', nonce: 'test-nonce' });
  v.touch(true); await vi.advanceTimersByTimeAsync(100); v.touch(false); expect(packets.filter(p => (p as { kind: string }).kind === 'EDGE')).toHaveLength(2);
  v.close(); const count = packets.length; await vi.advanceTimersByTimeAsync(2000); expect(packets).toHaveLength(count);
});
