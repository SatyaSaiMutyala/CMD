// ATS: Round 3 (the CMD's interview round) and the salary approval. Real
// server, real socket, in-memory MongoDB, and a stand-in for ATS.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.HOOK_KEY_ATS = 'ats-hook-key';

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
const hook = (body, key = 'ats-hook-key') =>
  call('POST', '/api/hooks/ats/changed', { body, headers: { 'x-api-key': key } });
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

const ROUND3 = {
  id: 'round3.CAN-10421', stage: 'round3', kind: 'round3', ref: 'CAN-10421', name: 'Ravi Teja', by: 'Kavya Rao',
  at: '2026-11-28', amount_text: '', headline: 'Round 3 · Management Selection',
  actions: {
    approve: {
      label: 'Select', title: 'SELECT AT ROUND 3', to: 'HR Final · salary negotiation', fine: '', done: '',
      reason: { label: 'Key strengths observed', required: true },
      fields: [
        { key: 'recommendation', label: 'Recommendation', type: 'choice', required: true, options: ['Strong Hire', 'Hire', 'Maybe'] },
        { key: 'r1', label: 'Strategic Thinking (1 to 5)', type: 'number', required: true, min: 1, max: 5 },
      ],
    },
    sendback: null,
    reject: { label: 'Reject', title: 'Reject', to: 'Rejected', fine: '', done: '', reason: { label: 'Why', required: true }, fields: [] },
  },
};
const fake = { calls: [], server: null, status: null };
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
        if (req.headers['x-api-key'] !== 'ats-api-key') return send(401, { ok: false, error: 'Invalid API key.' });
        if (fake.status) return send(fake.status, { ok: false, error: 'ATS has no active CMD login for the hub to act as.' });
        const pending = { round3: 1, ctc: 1, total: 2 };
        if (req.url === '/api/cmdhub/pending') {
          return send(200, {
            ok: true,
            pending,
            stages: [
              { key: 'round3', name: 'CMD Round', count: 1, items: [ROUND3] },
              { key: 'ctc', name: 'CTC Approval', count: 1, items: [] },
            ],
          });
        }
        if (req.url === '/api/cmdhub/items/round3.CAN-10421') {
          return send(200, {
            ok: true,
            item: { ...ROUND3, stage_name: 'CMD Round', sections: [{ title: 'Candidate', rows: [{ label: 'Experience', value: '8 yrs' }] }], documents: [{ id: 'resume', name: 'ravi.pdf', group: 'Resume', size: '' }], activity: [] },
          });
        }
        if (req.url === '/api/cmdhub/items/round3.CAN-10421/approve') {
          if (!body.inputs || !body.inputs.recommendation) return send(422, { ok: false, error: 'Choose your recommendation.' });
          return send(200, {
            ok: true, ref: 'CAN-10421', party: 'Ravi Teja', amount_text: '', verb: 'Selected', stays: false,
            from: { key: 'round3', name: 'CMD Round' }, to: { key: null, name: 'HR Final · salary negotiation' },
            message: 'Ravi Teja is selected.', pending: { round3: 0, ctc: 1, total: 1 },
          });
        }
        if (req.url === '/api/cmdhub/items/ctc.CAN-10500/sendback') {
          return send(200, {
            ok: true, ref: 'CAN-10500', party: 'Meena Iyer', amount_text: '₹7.5 LPA', verb: 'Sent back', stays: false,
            from: { key: 'ctc', name: 'CTC Approval' }, to: { key: null, name: 'HR · salary negotiation' },
            message: 'Sent back to HR.', pending: { round3: 0, ctc: 0, total: 0 },
          });
        }
        if (req.url === '/api/cmdhub/items/round3.CAN-10421/file-url?doc=resume') {
          return send(200, { ok: true, url: 'https://files.example.test/resumes/ravi.pdf?signature=abc' });
        }
        if (req.url === '/api/cmdhub/items/ctc.CAN-10499/approve') {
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

test('until ATS is set up here, its routes say so instead of failing', async () => {
  env.ats.url = '';
  env.ats.key = '';
  const res = await call('GET', '/api/software/ats/pending', { headers: authed() });
  assert.equal(res.status, 503);
  assert.match(res.json.message, /ATS is not connected/);
});

test('the lists and one candidate are forwarded with the server\'s key, sections and actions untouched', async () => {
  env.ats.url = `http://127.0.0.1:${fake.server.address().port}/`;
  env.ats.key = 'ats-api-key';
  const list = await call('GET', '/api/software/ats/pending', { headers: authed() });
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.pending, { round3: 1, ctc: 1, total: 2 });
  assert.deepEqual(list.json.stages[0].items[0].actions.approve.fields[0].options, ['Strong Hire', 'Hire', 'Maybe']);
  assert.equal(list.json.stages[0].items[0].actions.sendback, null);
  const one = await call('GET', '/api/software/ats/items/round3.CAN-10421', { headers: authed() });
  assert.equal(one.json.item.sections[0].rows[0].value, '8 yrs');
  assert.ok(fake.calls.every((c) => c.key === 'ats-api-key'));
  const { bySoftware } = (await call('GET', '/api/pending', { headers: authed() })).json;
  assert.equal(bySoftware.find((s) => s.software === 'ats').pending, 2);
});

test('the scorecard travels with the decision, and a refusal from ATS comes back in its words', async () => {
  const path = '/api/software/ats/items/round3.CAN-10421/approve';
  const refused = await call('POST', path, { headers: authed(), body: { stage: 'round3', reason: 'Strong.' } });
  assert.equal(refused.status, 422);
  assert.equal(refused.json.message, 'Choose your recommendation.');

  const strengths = 's'.repeat(900);
  const inputs = { recommendation: 'Hire', r1: 4, concerns: 'None.', summary: '' };
  const done = await call('POST', path, { headers: authed(), body: { stage: 'round3', reason: strengths, inputs } });
  assert.equal(done.status, 200);
  assert.equal(done.json.verb, 'Selected');
  assert.deepEqual(fake.calls.at(-1).body, { stage: 'round3', reason: strengths, by: 'Test CMD', inputs });

  const back = await call('POST', '/api/software/ats/items/ctc.CAN-10500/sendback', { headers: authed(), body: { stage: 'ctc', reason: 'Too high.' } });
  assert.equal(back.status, 200);

  const history = (await call('GET', '/api/decisions', { headers: authed() })).json;
  const rows = history.items || history.decisions || history;
  const mine = rows.filter((r) => r.software === 'ats');
  assert.deepEqual(mine.map((r) => r.verb).sort(), ['Selected', 'Sent back']);
  const selected = mine.find((r) => r.verb === 'Selected');
  assert.equal(selected.ref, 'CAN-10421');
  assert.equal(selected.party, 'Ravi Teja');
  assert.equal(selected.reason.length, 300);
  assert.equal(mine.find((r) => r.verb === 'Sent back').amount, '₹7.5 LPA');
  const { bySoftware } = (await call('GET', '/api/pending', { headers: authed() })).json;
  assert.equal(bySoftware.find((s) => s.software === 'ats').pending, 0);
});

test('a candidate decided in ATS meanwhile is a 409 the app can act on', async () => {
  const res = await call('POST', '/api/software/ats/items/ctc.CAN-10499/approve', { headers: authed(), body: { stage: 'ctc' } });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'moved');
});

test('ATS having no CMD login is the administrator\'s problem, said plainly', async () => {
  fake.status = 503;
  const res = await call('GET', '/api/software/ats/pending', { headers: authed() });
  fake.status = null;
  assert.equal(res.status, 502);
  assert.match(res.json.message, /tell the administrator/);
});

test('the resume opens through a short-lived link of ATS\'s own', async () => {
  const link = await call('POST', '/api/software/ats/items/round3.CAN-10421/files/resume/link', { headers: authed(), body: {} });
  assert.equal(link.status, 200);
  const res = await fetch(link.json.url.replace(/^https?:\/\/[^/]+/, base), { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://files.example.test/resumes/ravi.pdf?signature=abc');
});

test('a candidate reaching the CMD rings at once; one leaving only refreshes', async () => {
  const { events } = await connect();
  assert.equal((await hook({}, 'wrong')).status, 401);

  const arrived = await hook({
    software: 'ats',
    pending: { round3: 1, ctc: 1, total: 2 },
    changes: [{ ref: 'CAN-10500', party: 'Meena Iyer', amount_text: '₹7.5 LPA', from: null, to: 'ctc' }],
  });
  assert.equal(arrived.status, 200);
  assert.equal(arrived.json.notified.arrivals, 1);
  await settle();
  const arrival = events.find((e) => e.name === 'hub:arrival');
  assert.ok(arrival, 'the app is told a new approval arrived');
  assert.match(arrival.payload.body, /Meena Iyer/);
  assert.match(arrival.payload.body, /ATS · CTC Approval/);

  events.length = 0;
  const left = await hook({
    pending: { round3: 0, ctc: 1, total: 1 },
    changes: [{ ref: 'CAN-10421', party: 'Ravi Teja', amount_text: '', from: 'round3', to: null }],
  });
  assert.equal(left.json.notified.arrivals, 0);
  await settle();
  assert.ok(events.some((e) => e.name === 'hub:changed'));
  assert.equal(events.some((e) => e.name === 'hub:arrival'), false);
});
