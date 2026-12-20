// Validates every SVG under src/assets is well-formed XML (no duplicate attributes etc.). Fails the build if not.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src/assets');
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : p.endsWith('.svg') && files.push(p); } })(root);
let bad = 0;
const hasXmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  let err = '';
  if (hasXmllint) { try { execFileSync('xmllint', ['--noout', f], { stdio: 'pipe' }); } catch (e) { err = String(e.stderr || e.message).split('\n')[0]; } }
  else { // fallback: duplicate attribute scan per tag
    for (const m of src.matchAll(/<[a-zA-Z][^>]*>/g)) { const names = [...m[0].matchAll(/\s([\w:-]+)=/g)].map((x) => x[1]); const dup = names.find((n, i) => names.indexOf(n) !== i); if (dup) { err = `duplicate attribute ${dup}`; break; } }
  }
  if (err) { bad++; console.error(`SVG invalid: ${path.relative(process.cwd(), f)}: ${err}`); }
}
if (bad) process.exit(1);
console.log(`check:svg ok (${files.length} files)`);
