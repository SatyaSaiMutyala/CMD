// Searching one software's waiting list: ?search=… on the pending route.
// Real server, in-memory MongoDB, and stand-ins for two sources: eDOS (which
// is sent the words, since it lists only its first 200) and ATS (which sends
// everything, and is searched here).
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';

const http = require('node:http');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { start, stop } = require('../src/server');
const env = require('../src/config/env');
const User = require('../src/models/User');
const { found, matches, searchText, wordsOf } = require('../src/services/search');

let mongo;
let base;
let token;
const calls = [];
let fake;

const call = async (path) => {
  const res = await fetch(base + path, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, json: await res.json() };
};

const EDOS = Array.from({ length: 50 }, (_, i) => ({
  id: i + 1, stage: 1, code: `T${String(i + 1).padStart(4, '0')}`, name: i === 44 ? 'Vitamin D Chandigarh Panel' : `Test ${i + 1}`,
  action: 'create', note: '', by: i % 2 ? 'Asha Rao' : 'Kiran', at: '2026-12-01', mrp_text: '₹650',
}));
const ATS = [
  { id: 'round3.CAN-1', stage: 'round3', ref: 'CAN-1', name: 'Ravi Teja', by: 'Kavya Rao', tags: ['Referral'],
    actions: { approve: { label: 'Select', title: 'SELECT AT ROUND 3' }, reject: { label: 'Reject' } } },
  { id: 'ctc.CAN-2', stage: 'ctc', ref: 'CAN-2', name: 'Meena Iyer', amount_text: '₹7.5 LPA', by: 'Anitha K', sub: 'Senior Biochemist' },
];

before(async () => {
  mongo = await MongoMemoryServer.create();
  const server = await start({ port: 0, mongoUri: mongo.getUri(), reminder: false });
  base = `http://localhost:${server.address().port}`;
  await User.create({ name: 'Test CMD', email: 'cmd@example.com', password_hash: await bcrypt.hash('correct-horse', 4) });
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'cmd@example.com', password: 'correct-horse' }),
  });
  token = (await login.json()).token;

  fake = http.createServer((req, res) => {
    calls.push(req.url);
    const url = new URL(req.url, 'http://x');
    const send = (json) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    if (url.pathname === '/edos/api/cmdhub/pending') {
      // eDOS lists its first 20 here; with ?search it looks through all 50 first
      const q = (url.searchParams.get('search') || '').toLowerCase();
      const rows = q ? EDOS.filter((r) => `${r.code} ${r.name} ${r.by}`.toLowerCase().includes(q)) : EDOS;
      return send({
        ok: true, pending: { req: 50, total: 50 }, ...(q ? { search: q } : {}),
        stages: [{ key: 'req', stage: 1, name: 'Test Approval', count: q ? rows.length : 50, items: rows.slice(0, 20) }],
      });
    }
    return send({
      ok: true, pending: { round3: 1, ctc: 1, total: 2 },
      stages: [
        { key: 'round3', name: 'CMD Round', count: 1, value_text: '₹0', items: [ATS[0]] },
        { key: 'ctc', name: 'CTC Approval', count: 1, items: [ATS[1]] },
      ],
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const at = `http://127.0.0.1:${fake.address().port}`;
  env.edos.url = `${at}/edos`;
  env.edos.key = 'k';
  env.ats.url = `${at}/ats`;
  env.ats.key = 'k';
});

after(async () => {
  fake.close();
  await stop();
  await mongo.stop();
});

test('the words are tidied, and every one of them must be found', () => {
  assert.equal(searchText('  Ravi   TEJA '), 'Ravi TEJA');
  assert.equal(searchText(undefined), '');
  assert.equal(searchText(['a']), '');
  assert.equal(searchText('x'.repeat(200)).length, 80);
  assert.deepEqual(wordsOf(' Ravi  teja'), ['ravi', 'teja']);
  assert.equal(matches(ATS[0], ['ravi', 'kavya']), true);
  assert.equal(matches(ATS[0], ['referral']), true, 'tags are searched');
  assert.equal(matches(ATS[0], ['ravi', 'meena']), false);
  // the wording of the buttons is not the item
  assert.equal(matches(ATS[0], ['select']), false);
  assert.equal(matches(ATS[1], ['7.5']), true);
});

test('counts become what matched; the true totals are left alone', () => {
  const data = {
    ok: true, pending: { a: 2, total: 2 },
    stages: [{ key: 'a', count: 2, value_text: '₹9', items: [{ name: 'One' }, { name: 'Two' }] }],
  };
  const out = found(data, 'two');
  assert.deepEqual(out.pending, { a: 2, total: 2 });
  assert.deepEqual(out.stages, [{ key: 'a', count: 1, items: [{ name: 'Two' }] }]);
  assert.equal(out.search, 'two');
  assert.equal(found(data, '   '), data);
});

test('the 45th of 50 is found, though the list shows only the first 20', async () => {
  const list = await call('/api/software/edos/pending');
  assert.equal(list.json.stages[0].items.length, 20);
  assert.equal(list.json.stages[0].items.some((r) => r.id === 45), false);

  const res = await call('/api/software/edos/pending?search=chandigarh');
  assert.equal(res.status, 200);
  assert.equal(calls.at(-1), '/edos/api/cmdhub/pending?search=chandigarh');
  assert.deepEqual(res.json.stages[0].items.map((r) => r.id), [45]);
  assert.equal(res.json.stages[0].count, 1);
  assert.equal(res.json.search, 'chandigarh');
  // the totals are still the whole queue
  assert.equal(res.json.pending.total, 50);

  // more matches than one answer lists: the count says how many there are
  const many = await call('/api/software/edos/pending?search=asha');
  assert.equal(many.json.stages[0].items.length, 20);
  assert.equal(many.json.stages[0].count, 25);
});

test('a source that does not know the parameter is searched here, the same way', async () => {
  const res = await call('/api/software/ats/pending?search=' + encodeURIComponent('MEENA biochemist'));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.stages.map((s) => [s.key, s.count, s.items.map((i) => i.id)]), [
    ['round3', 0, []],
    ['ctc', 1, ['ctc.CAN-2']],
  ]);
  assert.equal(res.json.stages[0].value_text, undefined);
  assert.equal((await call('/api/software/ats/pending?search=select')).json.stages[0].count, 0);
  assert.equal((await call('/api/software/ats/pending?search=nobody')).json.stages[1].count, 0);
});

test('a search never changes what the hub remembers is waiting', async () => {
  await call('/api/software/ats/pending');
  const before = (await call('/api/pending')).json.bySoftware.find((s) => s.software === 'ats').pending;
  await call('/api/software/ats/pending?search=nobody');
  const after = (await call('/api/pending')).json.bySoftware.find((s) => s.software === 'ats').pending;
  assert.equal(before, 2);
  assert.equal(after, 2);
  // an empty search is the plain list
  const plain = await call('/api/software/ats/pending?search=%20%20');
  assert.equal(plain.json.search, undefined);
  assert.equal(plain.json.stages[0].value_text, '₹0');
});
