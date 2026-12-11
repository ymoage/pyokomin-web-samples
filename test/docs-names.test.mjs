// 解説（docs/*.md）に書いたファイルと関数の名前が、本当にあるかを確かめる網。
// コードの名前を変えたのに解説が古いまま、を落とす。docs/spec/ は仕様書の写しなので見ない。
//
// 決まり（docs/README.md の「解説の書き方の決まり」と同じ）:
// - ファイル: `src/pyokomin-client.js` のように、` で囲んだリポジトリの一番上からの道（/ を含む）か、
//   拡張子の付いた名前（`meter.html` など）。<画面> のような <…> は「何かの名前が入る所」として扱い、合う物が1つあればよい
// - 関数: ` で囲み、名前のあとに () を付けた物（`sign()`・`CommentList.add()`・`mount(host)`）。
//   最後の名前がコードにあるかを見る。大文字で始まる前の名前（クラスなど）もコードにあるかを見る
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRS = ['src', 'screens', 'pages', 'tools'];
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const FILE_EXT = /\.(js|mjs|html|css|md|json)$/;

/** リポジトリの中の道を全部（ファイルと、フォルダは末尾に / を付けて） */
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (ent.isDirectory()) {
      out.push(rel + '/');
      walk(full, out);
    } else {
      out.push(rel);
    }
  }
  return out;
}

/** 解説のファイル（docs の直下の .md だけ・docs/spec/ は入らない） */
function docFiles() {
  const dir = path.join(ROOT, 'docs');
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => path.join(dir, e.name));
}

/** ` で囲んだ物の中身を全部（``` の囲みは除く・`` で囲んだ物も読む） */
function codeSpans(text) {
  const body = text.replace(/^```[\s\S]*?^```/gm, '');
  const out = [];
  const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
  let m;
  while ((m = re.exec(body))) out.push(m[2].trim().replace(/^`([^`]+)`$/, '$1')); // `` `sign()` `` の形は中の名前を見る
  return out;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** <…> を「/ を含まない何か」にした正規表現 */
function placeholderRe(p) {
  return new RegExp('^' + p.split(/<[^<>/]+>/).map(escapeRe).join('[^/]+') + '$');
}

function isPathLike(s) {
  if (/[\s:?*"'`]/.test(s) || s.startsWith('/') || s.startsWith('.')) return false;
  return s.includes('/') || FILE_EXT.test(s);
}

const CALL_RE = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\([^()]*\)$/;

/** 1つの解説から、ファイルの道と関数の名前を拾う */
export function extractRefs(text) {
  const paths = new Set();
  const calls = new Set();
  for (const span of codeSpans(text)) {
    const call = CALL_RE.exec(span);
    if (call) calls.add(call[1]);
    else if (isPathLike(span)) paths.add(span);
  }
  return { paths: [...paths], calls: [...calls] };
}

/** 道があるか（<…> は合う物が1つでもあればよい・/ を含まない名前は、どこかに同じ名前のファイルがあればよい） */
function pathExists(ref, all) {
  if (ref.includes('/')) {
    if (!/<[^<>]+>/.test(ref)) return all.includes(ref) || all.includes(ref.replace(/\/$/, '') + '/');
    const re = placeholderRe(ref);
    return all.some((a) => re.test(a));
  }
  const re = /<[^<>]+>/.test(ref) ? placeholderRe(ref) : new RegExp('^' + escapeRe(ref) + '$');
  return all.some((a) => !a.endsWith('/') && re.test(a.split('/').pop()));
}

function readSources() {
  const files = walk(ROOT).filter((a) => SOURCE_DIRS.some((d) => a.startsWith(d + '/')) && /\.(js|mjs|html)$/.test(a));
  return files.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
}

/** 関数の名前がコードにあるか（最後の名前と、大文字で始まる前の名前） */
function callMissing(call, source) {
  const parts = call.split('.');
  const need = [parts[parts.length - 1], ...parts.slice(0, -1).filter((p) => /^[A-Z]/.test(p))];
  return need.filter((n) => !new RegExp(`(^|[^\\w$])${escapeRe(n)}([^\\w$]|$)`).test(source));
}

test('解説に書いたファイルは、どれもリポジトリにある', () => {
  const all = walk(ROOT);
  const missing = [];
  let checked = 0;
  for (const file of docFiles()) {
    for (const ref of extractRefs(fs.readFileSync(file, 'utf8')).paths) {
      checked++;
      if (!pathExists(ref, all)) missing.push(`${path.basename(file)}: ${ref}`);
    }
  }
  assert.ok(checked > 20, `ファイルの名前を拾えていない（${checked} 個）。拾い方が壊れていないか確かめる`);
  assert.deepEqual(missing, [], '解説に書いたファイルが見つからない');
});

test('解説に () を付けて書いた関数の名前は、どれもコード（src・screens・pages・tools）にある', () => {
  const source = readSources();
  const missing = [];
  let checked = 0;
  for (const file of docFiles()) {
    for (const call of extractRefs(fs.readFileSync(file, 'utf8')).calls) {
      checked++;
      const lost = callMissing(call, source);
      if (lost.length) missing.push(`${path.basename(file)}: ${call}（${lost.join('・')}）`);
    }
  }
  assert.ok(checked > 30, `関数の名前を拾えていない（${checked} 個）。拾い方が壊れていないか確かめる`);
  assert.deepEqual(missing, [], '解説に書いた関数がコードに無い');
});

test('拾い方: 道・<画面> の形・() 付きの名前を拾い、URL や鍵の形は拾わない', () => {
  const r = extractRefs(
    [
      '`src/pyokomin-client.js` と `screens/<画面>/<画面>-logic.js`、`meter.html`、`sign()`、`CommentList.add()`、`mount(host)`',
      '`ws://127.0.0.1:8080/api/v1/events`・`pyk1.<鍵のID>.<秘密>`・`?bg=clear`・`` `x()` ``',
      '```js',
      'notChecked();',
      '```',
    ].join('\n'),
  );
  assert.deepEqual(r.paths.sort(), ['meter.html', 'screens/<画面>/<画面>-logic.js', 'src/pyokomin-client.js'].sort());
  assert.deepEqual(r.calls.sort(), ['CommentList.add', 'mount', 'sign', 'x'].sort());
  const all = walk(ROOT);
  assert.equal(pathExists('screens/<画面>/<画面>-logic.js', all), true);
  assert.equal(pathExists('screens/<画面>/<画面>-nothing.js', all), false);
  assert.equal(pathExists('nothing-here.js', all), false);
  assert.deepEqual(callMissing('NoSuchClass.add', readSources()), ['NoSuchClass']);
});
