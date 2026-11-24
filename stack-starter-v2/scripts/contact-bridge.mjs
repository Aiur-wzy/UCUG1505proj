/** Reuse the external, configured course bridge; never install or upgrade it silently. */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.resolve(process.env.FLOCK_SERIAL_BRIDGE || path.join(root, '../../Arduino IDE/p5.serialserver-main'));
const node = process.env.FLOCK_BRIDGE_NODE || (process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'nodejs/node.exe') : 'node');
const action = process.argv[2] || 'check';
if (!['check', 'start', 'stop'].includes(action)) throw Error('Use check, start or stop.');
if (!fs.existsSync(path.join(directory, 'scripts/server-control.js'))) throw Error(`Configured bridge missing: ${directory}. Set FLOCK_SERIAL_BRIDGE, or use Virtual contact (no bridge needed).`);
console.log(`Bridge directory: ${directory}\nBridge runtime: ${node}`);
const probe = spawnSync(node, ['-e', `if (+process.versions.node.split('.')[0] < 20) throw Error('Node 20+ required'); const p=require('./package.json'); const {SerialPort}=require('serialport'); console.log(JSON.stringify({node:process.version,bridge:p.version,serialport:require('serialport/package.json').version,ws:require('ws/package.json').version})); SerialPort.list().then(p=>console.log(JSON.stringify({ports:p}))).catch(e=>{console.error(e);process.exitCode=1});`], { cwd: directory, stdio: 'inherit', windowsHide: true });
if (probe.error) throw probe.error;
if (probe.status) process.exit(probe.status);
if (action !== 'check') {
  const result = spawnSync(node, [path.join(directory, 'scripts/server-control.js'), action], { cwd: directory, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error; if (result.status) process.exit(result.status);
  console.log('Use the current port list above. Ignore any historical COM8 message from the old launcher.');
}
