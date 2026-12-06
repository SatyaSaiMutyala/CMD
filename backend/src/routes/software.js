// What the web and mobile apps call to read and decide approvals. Each call
// is forwarded to the source project that owns the data, with that project's
// key added here on the server.
//
//   GET  /api/software/:software/pending                      the CMD's lists there
//   GET  /api/software/:software/pending?search=words         only what matches
//   GET  /api/software/:software/items/:code                  one item in full
//   POST /api/software/:software/items/:code/:action          { stage, reason, photo?, inputs? }
//          action = approve | sendback | reject   (AIMS also: verify)
//   POST /api/software/:software/stages/:stage/approve-all    { codes? }
//   POST /api/software/:software/items/:code/files/:docId/link   -> { url }
//          a link that opens one attached document, good for two minutes
//   GET  /api/software/:software/items/:code/files/:docId/contents
//          what is inside a zip, where the source can look (TrustMark)
//
// Every action carries the stage the app believes the item is at; the source
// refuses it (409) if the item has moved since, so a double tap cannot act twice.
const express = require('express');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { findConnector } = require('../connectors');
const { requireAuth, refuseViewOnly } = require('../middleware/requireAuth');
const Decision = require('../models/Decision');
const { announceChange } = require('../services/notifier');
const { setPending } = require('../services/pending');
const { found, searchText } = require('../services/search');

const router = express.Router();
router.use(requireAuth);

router.param('software', (req, res, next, id) => {
  req.connector = findConnector(id);
  if (!req.connector) return res.status(404).json({ message: 'That software is not connected to the hub yet.' });
  return next();
});

// Runs a connector call; a refusal from the source keeps its status and message.
const forward = (fn) => async (req, res) => {
  try {
    return res.json(await fn(req));
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ message: err.message, ...err.extra });
    console.error(err);
    return res.status(500).json({ message: 'Something went wrong on the server.' });
  }
};

// The source's own count is the truth: keep ours in step with it, so the
// 15-minute reminder is right even if a webhook was missed.
const remember = async (software, data) => {
  const total = data && data.pending && Number(data.pending.total);
  if (Number.isFinite(total)) await setPending(software, total);
};

// The hub's own record of what the CMD decided — History on both apps reads
// it. Never allowed to fail the action it follows: that already happened.
const VERBS = { approve: 'Approved', verify: 'Verified', sendback: 'Sent back', reject: 'Rejected' };
const record = async (req, rows) => {
  try {
    await Decision.insertMany(rows.map((row) => ({ user: req.user._id, software: req.connector.id, ...row })));
  } catch (err) {
    console.error('[decisions] not recorded:', err.message);
  }
};

// A live selfie taken in the app, for the one decision that needs it (signing
// a Sales Pulse contract). It is passed straight on to the source, which keeps
// it with the contract; the hub stores nothing of it. Anything that is not an
// image of a sensible size is refused before it leaves here.
const PHOTO = /^data:image\/(jpe?g|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 7 * 1024 * 1024;
const livePhoto = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > MAX_PHOTO_CHARS || !PHOTO.test(value)) {
    const err = new Error('That photo could not be read. Take the selfie again.');
    err.status = 400;
    throw err;
  }
  return value;
};

// What a decision needs beyond a reason, where the source asks for it (Sales
// Pulse 2.0: boxes ticked, scores given). A small flat set of plain values,
// passed on as it is; the source checks every one with its own rules.
const INPUT_KEY = /^[A-Za-z0-9_.-]{1,40}$/;
const decisionInputs = (value) => {
  if (value === undefined || value === null) return undefined;
  const bad = () => {
    const err = new Error('Those details could not be read. Please try again.');
    err.status = 400;
    return err;
  };
  if (typeof value !== 'object' || Array.isArray(value)) throw bad();
  const keys = Object.keys(value);
  if (keys.length > 40) throw bad();
  const out = {};
  keys.forEach((key) => {
    const v = value[key];
    if (!INPUT_KEY.test(key)) throw bad();
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[key] = v;
    else if (typeof v === 'string' && v.length <= 2000) out[key] = v;
    else throw bad();
  });
  return keys.length ? out : undefined;
};

// With ?search=… only the items that match come back, looked for in
// everything that software has waiting (see services/search.js).
router.get('/:software/pending', forward(async (req) => {
  const search = searchText(req.query.search);
  if (search) return found(await req.connector.pending({ search }), search);
  const data = await req.connector.pending();
  await remember(req.connector.id, data);
  return data;
}));

router.get('/:software/items/:code', forward((req) => req.connector.item(req.params.code)));

// A browser tab (or the phone's browser) cannot send the login token when it
// simply opens a URL, so a document is opened through a link that carries its
// own short-lived, single-purpose token instead. See routes/files.js.
const FILE_LINK_SECONDS = 120;
router.post('/:software/items/:code/files/:docId/link', forward(async (req) => {
  const token = jwt.sign(
    { typ: 'file', sub: String(req.user._id), sw: req.connector.id, code: req.params.code, doc: req.params.docId },
    env.jwtSecret,
    { expiresIn: FILE_LINK_SECONDS },
  );
  const base = (env.publicUrl || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  return { url: `${base}/api/files/${token}`, expires_in: FILE_LINK_SECONDS };
}));

// Looking inside an archive without downloading it. Each entry that can be
// opened is opened like any other document, through a link (see the source's
// connector for the document id of a file inside a zip).
router.get('/:software/items/:code/files/:docId/contents', forward((req) => {
  if (!req.connector.contents) {
    const err = new Error('That software does not open archives here.');
    err.status = 400;
    throw err;
  }
  return req.connector.contents(req.params.code, req.params.docId);
}));

// Deciding is the CMD's alone: a view-only account is refused before
// anything is sent to the source.
router.post('/:software/items/:code/:action', refuseViewOnly, forward(async (req) => {
  const { action, code } = req.params;
  if (!req.connector.actions.includes(action)) {
    const err = new Error(`Unknown action. Use one of: ${req.connector.actions.join(', ')}.`);
    err.status = 400;
    throw err;
  }
  const data = await req.connector.act(code, action, {
    stage: req.body?.stage,
    // A source whose decisions carry a written note (Sales Pulse 2.0: conditions,
    // what to change) says how long it may be; the hub's own record keeps 300.
    reason: req.body?.reason ? String(req.body.reason).slice(0, req.connector.reasonMax || 300) : undefined,
    by: req.user.name,
    photo: livePhoto(req.body?.photo),
    inputs: decisionInputs(req.body?.inputs),
  });
  await remember(req.connector.id, data);
  await record(req, [{
    // What the source calls the item and who or what it is about (the
    // names differ: LedgerTrace says invoice / vendor, eDOS says ref / party)
    ref: data.ref || data.invoice || code,
    party: data.party || data.vendor || '',
    amount: data.amount_text || '',
    // The source's own word where it has one (AIMS: "Verified" at its first
    // gate). Approving at the release stage is releasing the payment.
    verb: data.verb
      ? String(data.verb).slice(0, 30)
      : action === 'approve' && data.from && data.from.key === 'rel' ? 'Released' : VERBS[action],
    from_stage: data.from ? data.from.key || data.from.name : null,
    to_stage: data.to ? data.to.key || data.to.name : null,
    reason: req.body?.reason ? String(req.body.reason).slice(0, 300) : '',
  }]);
  // The CMD's other devices refresh at once, without waiting for the source's webhook.
  announceChange(req.connector.id, data.from ? data.from.key : null);
  return data;
}));

router.post('/:software/stages/:stage/approve-all', refuseViewOnly, forward(async (req) => {
  if (!req.connector.approveAll) {
    const err = new Error('That software decides one item at a time.');
    err.status = 400;
    throw err;
  }
  const codes = Array.isArray(req.body?.codes) ? req.body.codes.map(String) : undefined;
  const data = await req.connector.approveAll(req.params.stage, { codes, by: req.user.name });
  await remember(req.connector.id, data);
  const moved = Array.isArray(data.moved_items) ? data.moved_items : (data.moved || []).map((ref) => ({ code: ref }));
  await record(req, moved.map((item) => ({
    ref: item.code,
    party: item.vendor || '',
    amount: item.amount_text || '',
    verb: 'Moved',
    from_stage: data.from ? data.from.key || data.from.name : null,
    to_stage: data.to ? data.to.key || data.to.name : null,
  })));
  announceChange(req.connector.id, data.from ? data.from.key : null);
  return data;
}));

module.exports = router;
