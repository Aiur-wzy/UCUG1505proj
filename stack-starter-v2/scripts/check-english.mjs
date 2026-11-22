import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const failures = [];
const textFiles = /\.(ts|js|mjs|css|html|json|svg|txt|md)$/;
async function check(entry) {
  const full = path.join(root, entry);
  const text = await readFile(full, 'utf8');
  text.split(/\r?\n/).forEach((line, index) => {
    if (/\p{Script=Han}/u.test(line)) failures.push(`${entry}:${index + 1}: non-English game content`);
  });
  if (entry.endsWith('.html') && !/<html\s+lang="en"/.test(text)) failures.push(`${entry}: use lang="en"`);
}
async function walk(directory) {
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(relative);
    else if (textFiles.test(entry.name)) await check(relative);
  }
}
await Promise.all([walk('src'), walk('dev'), walk('public/assets'), check('index.html')]);
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
else console.log('PASS English-only game source, assets and HTML metadata');
