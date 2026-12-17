// tests/i18n.test.mjs — 校验界面双语字典完整性与 t() 行为
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICT_EN, t, setLang, getLang, normLang } from '../static/js/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'vendor') continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

function collectKeys() {
  const keys = new Map(); // key -> [files]
  const add = (k, f) => { if (!keys.has(k)) keys.set(k, []); keys.get(k).push(f); };
  for (const f of walk(path.join(ROOT, 'static', 'js'))) {
    if (f.endsWith('i18n.js')) continue;
    const src = fs.readFileSync(f, 'utf8');
    const re = /(?<![\w.])t\(\s*(['"])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
    let m;
    while ((m = re.exec(src))) add(m[2].replace(/\\'/g, "'").replace(/\\"/g, '"'), path.basename(f));
  }
  const html = fs.readFileSync(path.join(ROOT, 'static', 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-title)?="([^"]+)"/g)) add(m[1], 'index.html');
  return keys;
}

test('every t() key in the UI has an English translation', () => {
  const keys = collectKeys();
  assert.ok(keys.size > 200, `expected >200 keys, got ${keys.size}`);
  const missing = [...keys.keys()].filter((k) => !Object.prototype.hasOwnProperty.call(DICT_EN, k));
  assert.deepEqual(missing, [], `missing EN translations: ${JSON.stringify(missing)}`);
});

test('placeholder indexes match between zh key and EN value', () => {
  const ph = (s) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');
  const bad = [];
  for (const [k, v] of Object.entries(DICT_EN)) {
    if (ph(k) !== ph(v)) bad.push([k, v]);
  }
  assert.deepEqual(bad, [], `placeholder mismatch: ${JSON.stringify(bad)}`);
});

test('t() returns source in zh and translation in en, with {n} substitution', () => {
  setLang('zh');
  assert.equal(t('第 {0} / {1} 组', 2, 3), '第 2 / 3 组');
  assert.equal(t('今日'), '今日');
  setLang('en');
  assert.equal(t('第 {0} / {1} 组', 2, 3), 'Set 2 / 3');
  assert.equal(t('今日'), 'Today');
  assert.equal(t('a string without translation'), 'a string without translation');
  setLang('zh');
});

test('normLang / getLang fall back to zh', () => {
  assert.equal(normLang('en-US'), 'en');
  assert.equal(normLang('EN'), 'en');
  assert.equal(normLang('zh-CN'), 'zh');
  assert.equal(normLang(''), 'zh');
  assert.equal(normLang(undefined), 'zh');
  setLang('EN');
  assert.equal(getLang(), 'en');
  setLang('zh');
});
