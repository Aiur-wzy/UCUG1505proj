// The desktop process exclusively owns the selected port. A token separates renderer sessions.
class SerialConnection {
  constructor(Port, emit) { this.Port = Port; this.emit = emit; this.port = null; this.id = null; }

  async close() {
    const port = this.port;
    this.port = null;
    this.id = null;
    if (port?.isOpen) await new Promise((resolve, reject) => port.close(error => error ? reject(error) : resolve()));
  }

  async command(id, method, data) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw Error('Invalid session');
    if (method === 'connect') { await this.close(); this.id = id; return; }
    if (id !== this.id) return;
    if (method === 'close') return this.close();
    if (method === 'list') {
      this.emit(id, { method, data: (await this.Port.list()).map(port => port.path) });
      return;
    }
    if (method === 'openserial') {
      if (this.port || !(await this.Port.list()).some(port => port.path === data)) throw Error('Serial port unavailable');
      const port = new this.Port({ path: data, baudRate: 9600, autoOpen: false });
      this.port = port;
      const send = (method, data) => { if (this.port === port) this.emit(id, { method, data }); };
      port.on('error', error => send('error', error.message));
      port.on('close', () => { send('close', port.path); if (this.port === port) this.port = null; });
      port.on('data', bytes => send('bytes', Array.from(bytes)));
      try { await new Promise((resolve, reject) => port.open(error => error ? reject(error) : resolve())); }
      catch (error) { this.port = null; throw error; }
      send('openserial', data);
      return;
    }
    if (method !== 'write' || !this.port?.isOpen || typeof data !== 'string' || !/^CC1 HELLO [a-zA-Z0-9-]{1,40}\n$/.test(data)) throw Error('Invalid serial command');
    await new Promise((resolve, reject) => this.port.write(data, error => error ? reject(error) : resolve()));
  }
}
module.exports = { SerialConnection };
