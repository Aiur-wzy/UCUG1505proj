import { readFile } from 'node:fs/promises';
const catalog = JSON.parse(await readFile(new URL('../src/i18n/zh-CN.json', import.meta.url), 'utf8'));
const placeholders = s => [...s.matchAll(/\{\d+\}/g)].map(m => m[0]).sort().join(',');
const failures = [];
for (const [english, chinese] of Object.entries(catalog)) {
  if (!english.trim() || typeof chinese !== 'string' || !chinese.trim()) failures.push(`Empty translation: ${english}`);
  else if (placeholders(english) !== placeholders(chinese)) failures.push(`Placeholder mismatch: ${english}`);
  if (/\p{Script=Han}/u.test(english)) failures.push(`English source key contains Chinese: ${english}`);
}
for (const entry of ['index.html', 'dev/game.html']) {
  const html = await readFile(new URL(`../${entry}`, import.meta.url), 'utf8');
  if (!/<html\s+lang="en"/.test(html)) failures.push(`${entry}: keep English fallback metadata before application startup`);
}
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
else console.log(`PASS bilingual catalog: ${Object.keys(catalog).length} English/Chinese messages with matching placeholders`);
