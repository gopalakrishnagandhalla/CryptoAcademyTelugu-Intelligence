// Site consistency: same text keys in both languages, every page wired into the shell, and one cache version everywhere.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import vm from 'node:vm';
const root = new URL('../', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8');
const box = {window: {}}; vm.runInNewContext(read('assets/i18n.js'), box); const {en, te} = box.window.CAT_TEXT;
// 'x.' keys translate labels made by the modules; English shows the label itself
const keys = o => Object.keys(o).filter(k => !k.startsWith('x.')).sort();
assert.deepEqual(keys(te), keys(en), 'the same keys in English and Telugu');
const slots = s => (s.match(/\{\w+\}/g) || []).filter((x, i, a) => a.indexOf(x) === i).sort().join();
for (const k of keys(en)) assert.equal(slots(te[k]), slots(en[k]), 'the same {values} in both languages: ' + k);
const pages = readdirSync(root).filter(f => f.endsWith('.html')), sw = read('sw.js'), map = read('sitemap.xml'), ver = /cat-v(\d+)/.exec(sw)[1];
for (const p of pages) {
  const h = read(p);
  assert.ok(sw.includes(`'${p}'`), p + ' is in sw.js'); assert.ok(['index.html', '404.html'].includes(p) || map.includes('/' + p + '<'), p + ' is in sitemap.xml');
  for (const m of h.matchAll(/(?:src|href)="(assets\/[\w.-]+\.(?:js|css))(\?v=(\d+))?"/g)) { assert.equal(m[3], ver, `${p}: ${m[1]} has the version of sw.js`); assert.ok(existsSync(new URL(m[1], root))); }
  for (const m of h.matchAll(/data-i18n="([^"]+)"/g)) assert.ok(m[1] in en, `${p}: text key ${m[1]} exists`);
}
for (const m of sw.matchAll(/'([\w/.-]+\.(?:html|js|css|png))'/g)) assert.ok(existsSync(new URL(m[1], root)), 'sw.js lists an existing file: ' + m[1]);
console.log(`Site tests passed: ${pages.length} pages, ${keys(en).length} texts`);
