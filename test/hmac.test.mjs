// 名乗りの印の計算（HMAC-SHA256）: crypto.subtle と自前の両方を、RFC 4231 の値と Node の crypto で確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const PyokominClient = createRequire(import.meta.url)('../src/pyokomin-client.js');

const hex = (u8) => Buffer.from(u8).toString('hex');
const bytes = (n, v) => new Uint8Array(n).fill(v);
const text = (s) => new TextEncoder().encode(s);

// RFC 4231 の試験の値（HMAC-SHA-256）
const RFC4231 = [
  { name: '1', key: bytes(20, 0x0b), data: text('Hi There'), mac: 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7' },
  { name: '2', key: text('Jefe'), data: text('what do ya want for nothing?'), mac: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843' },
  { name: '3', key: bytes(20, 0xaa), data: bytes(50, 0xdd), mac: '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe' },
  {
    name: '6（鍵がブロックより長い）',
    key: bytes(131, 0xaa),
    data: text('Test Using Larger Than Block-Size Key - Hash Key First'),
    mac: '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
  },
  {
    name: '7（鍵も中身も長い）',
    key: bytes(131, 0xaa),
    data: text('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'),
    mac: '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2',
  },
];

for (const c of RFC4231) {
  test(`RFC 4231 の試験 ${c.name}: crypto.subtle`, async () => {
    assert.equal(hex(await PyokominClient.hmacSha256(c.key, c.data, globalThis.crypto.subtle)), c.mac);
  });
  test(`RFC 4231 の試験 ${c.name}: 自前の実装`, async () => {
    assert.equal(hex(await PyokominClient.hmacSha256(c.key, c.data, null)), c.mac);
  });
}

test('自前の実装は、いろいろな長さで Node の crypto と同じ（ブロックの境目 55・56・63・64・65 バイトを含む）', async () => {
  const key = randomBytes(32);
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 300, 1000]) {
    const data = randomBytes(n);
    const want = createHmac('sha256', key).update(data).digest('hex');
    assert.equal(hex(await PyokominClient.hmacSha256(new Uint8Array(key), new Uint8Array(data), null)), want, `${n} バイト`);
  }
});

test('印は challenge の文字列の UTF-8 に付け、base64url（= なし）で出す。subtle と自前で同じ', async () => {
  const secret = new Uint8Array(randomBytes(32));
  const challenge = 'q2Xc-_abcdefghijklmnopqrstuvwxyz0123456789ABC';
  const want = createHmac('sha256', secret).update(challenge, 'utf8').digest('base64url');
  assert.equal(await PyokominClient.sign(secret, challenge, globalThis.crypto.subtle), want);
  assert.equal(await PyokominClient.sign(secret, challenge, null), want);
  assert.doesNotMatch(want, /[=+/]/);
});

test('鍵の文字列を読む: pyk1.<鍵のID>.<秘密 32 バイト>。形が違えば null', () => {
  const secret = Buffer.alloc(32, 7).toString('base64url');
  const k = PyokominClient.parseToken(`  pyk1.0123456789abcdef.${secret}  `);
  assert.equal(k.keyId, '0123456789abcdef');
  assert.equal(k.secret.length, 32);
  assert.equal(PyokominClient.parseToken('pyk2.a.' + secret), null);
  assert.equal(PyokominClient.parseToken('pyk1.a.' + Buffer.alloc(16).toString('base64url')), null);
  assert.equal(PyokominClient.parseToken(''), null);
  assert.equal(PyokominClient.parseToken(undefined), null);
});
