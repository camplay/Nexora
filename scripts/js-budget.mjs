// Usage: node scripts/js-budget.mjs <repo root> (after pnpm build).
// Sums the gzip size of every JS chunk a prerendered route shell loads.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = process.argv[2]; const dir = path.join(root, ".next/server/app");
const out = [];
function walk(d){ for (const f of fs.readdirSync(d,{withFileTypes:true})) { const p=path.join(d,f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith(".html")) out.push(p);} }
walk(dir);
const gz = new Map();
const size = (c) => { if (!gz.has(c)) { const b = fs.readFileSync(path.join(root,".next",c)); gz.set(c, zlib.gzipSync(b).length);} return gz.get(c); };
const rows = [];
for (const f of out) {
  const html = fs.readFileSync(f,"utf8");
  const chunks = [...new Set([...html.matchAll(/\/_next\/(static\/chunks\/[^"'\s?]+\.js)/g)].map(m=>m[1]))];
  const total = chunks.reduce((s,c)=>s+size(c),0);
  rows.push([path.relative(dir,f).replace(/\.html$/,""), chunks.length, Math.round(total/1024)]);
}
rows.sort((a,b)=>b[2]-a[2]);
for (const r of rows) console.log(`${String(r[2]).padStart(5)} KB gz  ${String(r[1]).padStart(3)} files  /${r[0]}`);
