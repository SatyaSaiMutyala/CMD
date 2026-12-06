// Sales Pulse 2.0: seven kinds of approval, each item saying for itself what
// can be done with it and what the decision needs. Real server, real socket,
// in-memory MongoDB, and a stand-in for Sales Pulse.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.HOOK_KEY_SP2 = 'sp2-hook-key';

const http = require('node:http');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io } = require('socket.io-client');
const { start, stop } = require('../src/server');
const env = require('../src/config/env');
const User = require('../src/models/User');

let mongo;
let base;
let token;
const sockets = [];

const call = async (method, path, { body, headers } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
};
const authed = () => ({ authorization: `Bearer ${token}` });
const hook = (body, key = 'sp2-hook-key') =>
  call('POST', '/api/hooks/sp2/changed', { body, headers: { 'x-api-key': key } });
const connect = () =>
  new Promise((resolve) => {
    const sock = io(`${base}/hub`, { path: '/socket.io', transports: ['websocket'] });
    sockets.push(sock);
    const events = [];
    sock.onAny((name, payload) => events.push({ name, payload }));
    sock.on('connect', () => {
      sock.emit('hub:subscribe', { token });
      setTimeout(() => resolve({ sock, events }), 300);
    });
  });
const settle = () => new Promise((r) => setTimeout(r, 300));

const TEST_REQUEST = {
  id: 'test.TR-0007', stage: 'test', kind: 'test', ref: 'TR-0007', name: 'Anti-TPO Panel', by: 'Asha Rao',
  at: '2026-11-28', amount_text: '', headline: '02 · Operations',
  actions: {
    approve: {
      label: 'Approve', title: 'APPROVE AT THE OPERATIONS DESK', to: 'Economics desk', fine: '', done: '', reason: null,
      fields: [{ key: 'score', label: 'Feasibility & scope score (of 15)', type: 'number', required: true, min: 0, max: 15 }],
    },
    sendback: { label: 'Send back', title: 'Send back', to: 'The requester', fine: '', done: '', reason: { label: 'Why', required: true }, fields: [] },
    reject: null,
  },
};
const fake = { calls: [], server: null };
const startFake = () =>
  new Promise((resolve) => {
    fake.server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null;
        fake.calls.push({ method: req.method, url: req.url, key: req.headers['x-api-key'], body });
        const send = (status, json) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(json));
        };
        if (req.headers['x-api-key'] !== 'sp2-api-key') return send(401, { ok: false, error: 'Invalid API key.' });
        const pending = { quote: 0, camp: 0, lead: 1, proposal: 0, credit: 0, partner: 0, test: 1, total: 2 };
        if (req.url === '/api/cmdhub/pending') {
          return send(200, {
            ok: true,
            pending,
            stages: [
              { key: 'lead', name: 'Pipeline', count: 1, items: [] },
              { key: 'test', name: 'Add Test Requests', count: 1, items: [TEST_REQUEST] },
            ],
          });
        }
        if (req.url === '/api/cmdhub/items/test.TR-0007') {
          return send(200, {
            ok: true,
            item: { ...TEST_REQUEST, stage_name: 'Add Test Requests', sections: [{ title: 'Request', rows: [{ label: 'Stage', value: '02 · Operations' }] }], documents: [], activity: [] },
          });
        }
        if (req.url === '/api/cmdhub/items/test.TR-0007/approve') {
          if (!body.inputs || body.inputs.score === undefined) {
            return send(422, { ok: false, error: 'Enter your Feasibility & scope score, 0 to 15.' });
          }
          return send(200, {
            ok: true, ref: 'TR-0007', party: 'Anti-TPO Panel', amount_text: '', verb: 'Approved', stays: true,
            from: { key: 'test', name: 'Add Test Requests' }, to: { key: 'test', name: 'Economics desk' },
            message: 'Moved to the Economics desk.', pending,
          });
        }
        if (req.url === '/api/cmdhub/items/test.TR-0007/sendback') {
          return send(200, {
            ok: true, ref: 'TR-0007', party: 'Anti-TPO Panel', amount_text: '', verb: 'Sent back', stays: false,
            from: { key: 'test', name: 'Add Test Requests' }, to: { key: null, name: 'The requester' },
            message: 'Sent back.', pending: { ...pending, test: 0, total: 1 },
          });
        }
        if (req.url === '/api/cmdhub/items/lead.LEAD-3/file-url?doc=gst') {
          return send(200, { ok: true, url: 'https://salespulse.example.test/files/lead-documents/9?signature=abc' });
        }
        if (req.url === '/api/cmdhub/items/quote.QV2-0001/approve') {
          return send(409, { ok: false, code: 'moved', error: 'This is no longer waiting for your decision.' });
        }
        return send(404, { ok: false, error: 'That item no longer exists.' });
      });
    });
    fake.server.listen(0, '127.0.0.1', resolve);
  });

before(async () => {
  mongo = await MongoMemoryServer.create();
  const server = await start({ port: 0, mongoUri: mongo.getUri(), reminder: false });
  base = `http://localhost:${server.address().port}`;
  await User.create({ name: 'Test CMD', email: 'cmd@example.com', password_hash: await bcrypt.hash('correct-horse', 4) });
  token = (await call('POST', '/api/auth/login', { body: { email: 'cmd@example.com', password: 'correct-horse' } })).json.token;
  await startFake();
});

after(async () => {
  sockets.forEach((s) => s.close());
  fake.server.close();
  await stop();
  await mongo.stop();
});

test('until Sales Pulse 2.0 is set up here, its routes say so instead of failing', async () => {
  env.sp2.url = '';
  env.sp2.key = '';
  const res = await call('GET', '/api/software/sp2/pending', { headers: authed() });
  assert.equal(res.status, 503);
  assert.match(res.json.message, /Sales Pulse is not connected/);
});

test('the lists and one item are forwarded with the server\'s key, sections and actions untouched', async () => {
  env.sp2.url = `http://127.0.0.1:${fake.server.address().port}/`;
  env.sp2.key = 'sp2-api-key';
  const list = await call('GET', '/api/software/sp2/pending', { headers: authed() });
  assert.equal(list.status, 200);
  assert.equal(list.json.pending.total, 2);
  assert.equal(list.json.stages[1].items[0].actions.approve.fields[0].max, 15);
  const one = await call('GET', '/api/software/sp2/items/test.TR-0007', { headers: authed() });
  assert.equal(one.json.item.sections[0].rows[0].value, '02 · Operations');
  assert.ok(fake.calls.every((c) => c.key === 'sp2-api-key'));
  const { bySoftware } = (await call('GET', '/api/pending', { headers: authed() })).json;
  assert.equal(bySoftware.find((s) => s.software === 'sp2').pending, 2);
});

test('what a decision asks for travels with it, and Sales Pulse\'s refusal comes back in its words', async () => {
  const path = '/api/software/sp2/items/test.TR-0007/approve';
  const refused = await call('POST', path, { headers: authed(), body: { stage: 'test' } });
  assert.equal(refused.status, 422);
  assert.equal(refused.json.message, 'Enter your Feasibility & scope score, 0 to 15.');

  const done = await call('POST', path, { headers: authed(), body: { stage: 'test', inputs: { score: 12 } } });
  assert.equal(done.status, 200);
  assert.equal(done.json.stays, true);
  assert.deepEqual(fake.calls.at(-1).body, { stage: 'test', by: 'Test CMD', inputs: { score: 12 } });

  // Anything that is not a small flat set of plain values is refused here.
  for (const inputs of [[1], 'x', { deep: { a: 1 } }, { 'bad key': true }, { big: 'x'.repeat(2001) }]) {
    const bad = await call('POST', path, { headers: authed(), body: { stage: 'test', inputs } });
    assert.equal(bad.status, 400, JSON.stringify(inputs).slice(0, 40));
  }

  // A written note may be long here; the hub's own record keeps the first 300.
  const note = 'n'.repeat(1500);
  const back = await call('POST', '/api/software/sp2/items/test.TR-0007/sendback', { headers: authed(), body: { stage: 'test', reason: note } });
  assert.equal(back.status, 200);
  assert.equal(fake.calls.at(-1).body.reason.length, 1500);

  const history = (await call('GET', '/api/decisions', { headers: authed() })).json;
  const rows = history.items || history.decisions || history;
  const mine = rows.filter((r) => r.software === 'sp2');
  assert.deepEqual(mine.map((r) => r.verb).sort(), ['Approved', 'Sent back']);
  assert.equal(mine.find((r) => r.verb === 'Sent back').reason.length, 300);
  assert.equal(mine[0].ref, 'TR-0007');
});

test('an item decided elsewhere is a 409 the app can act on', async () => {
  const res = await call('POST', '/api/software/sp2/items/quote.QV2-0001/approve', { headers: authed(), body: { stage: 'quote' } });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'moved');
});

test('a document opens through Sales Pulse\'s own short-lived link', async () => {
  const link = await call('POST', '/api/software/sp2/items/lead.LEAD-3/files/gst/link', { headers: authed(), body: {} });
  assert.equal(link.status, 200);
  const res = await fetch(link.json.url.replace(/^https?:\/\/[^/]+/, base), { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://salespulse.example.test/files/lead-documents/9?signature=abc');
});

test('something reaching the CMD rings at once; a quiet move only refreshes', async () => {
  const { events } = await connect();
  assert.equal((await hook({}, 'wrong')).status, 401);

  const arrived = await hook({
    software: 'sp2',
    pending: { quote: 0, camp: 1, lead: 1, proposal: 0, credit: 0, partner: 0, test: 1, total: 3 },
    changes: [{ ref: 'CR-0001', party: 'Thyroid screening', amount_text: '', from: null, to: 'camp' }],
  });
  assert.equal(arrived.status, 200);
  assert.equal(arrived.json.notified.arrivals, 1);
  await settle();
  const arrival = events.find((e) => e.name === 'hub:arrival');
  assert.ok(arrival, 'the app is told a new approval arrived');
  assert.equal(arrival.payload.body, 'Thyroid screening · Sales Pulse 2.0 · Camp Requests');

  events.length = 0;
  const moved = await hook({
    pending: { quote: 0, camp: 1, lead: 1, proposal: 0, credit: 0, partner: 1, test: 1, total: 4 },
    changes: [{ ref: 'SP365/CAPEX/SIS/2026/0001', party: 'Kompally', from: 'partner', to: 'partner', silent: true }],
  });
  assert.equal(moved.json.notified.arrivals, 0);
  await settle();
  assert.ok(events.some((e) => e.name === 'hub:changed'));
  assert.equal(events.some((e) => e.name === 'hub:arrival'), false);
});
