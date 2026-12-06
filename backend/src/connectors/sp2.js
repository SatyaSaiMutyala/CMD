// Sales Pulse 2.0 — the new Sales Pulse (the salespulse-v2 project). The CMD
// is management there, and management may decide everything that is raised,
// so the hub shows all seven kinds of approval, read and decided through its
// own /api/cmdhub/* endpoints. See app/Http/Controllers/CmdHubController.php
// in that project.
//
//   quote     Special pricing     approve the prices asked, or reject
//   camp      Camp requests       approve, ask for changes, or reject
//   lead      Pipeline            the steps only management can take on a
//                                 deal: verify the contract, approve it
//   proposal  Proposals           approve, return for information, or reject
//   credit    Credit limits       approve or decline
//   partner   Partnering          the CGO, CFO and CMD desks: approve, return
//                                 for revision, or decline
//   test      Add Test requests   the five review desks: approve, send back
//                                 to the requester, or reject
//
// Each item says for itself what can be done with it and what each decision
// needs (a reason, boxes to tick, scores to give): the apps ask for exactly
// that, and it travels with the decision as `inputs`. Sales Pulse checks it
// again with its own rules.
//
// The key below is sent from this server only. The web and mobile apps call
// our routes with the CMD's login; they never see it.
const env = require('../config/env');

class SourceError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const NAME = 'Sales Pulse';
const configured = () => Boolean(env.sp2.url && env.sp2.key);
const base = () => env.sp2.url.replace(/\/+$/, '');

const call = async (method, path, body) => {
  if (!configured()) throw new SourceError(503, `${NAME} is not connected on this server yet.`);
  let res;
  try {
    res = await fetch(base() + path, {
      method,
      headers: {
        'X-Api-Key': env.sp2.key,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(env.sp2.timeoutMs),
    });
  } catch {
    throw new SourceError(502, `${NAME} could not be reached. Please try again.`);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON: handled below */
  }
  if (res.ok && data && data.ok) return data;
  // Our own key being wrong is a server problem, not something the CMD can fix.
  if (res.status === 401 || res.status === 503) {
    console.error(`[sp2] ${method} ${path} -> ${res.status}: ${data && data.error}`);
    throw new SourceError(502, `${NAME} refused the connection. Please tell the administrator.`);
  }
  const { ok, error, ...extra } = data || {};
  throw new SourceError(
    res.status >= 400 && res.status < 500 ? res.status : 502,
    error || `${NAME} could not complete that.`,
    extra,
  );
};

const id = (c) => encodeURIComponent(String(c));

// A document of a deal (the contract, the papers behind it) is kept by Sales
// Pulse, which hands out a link of its own that works for ten minutes: the
// browser is sent straight there.
const locate = async (c, docId) => {
  const said = await call('GET', `/api/cmdhub/items/${id(c)}/file-url?doc=${encodeURIComponent(String(docId))}`);
  return { url: said.url };
};

module.exports = {
  id: 'sp2',
  SourceError,
  configured,
  actions: ['approve', 'reject', 'sendback'],
  // conditions and requests for changes are written out in full
  reasonMax: 2000,
  // { pending: { quote, camp, lead, proposal, credit, partner, test, total },
  //   stages: [{ key, name, count, items: [...] }] }
  pending: () => call('GET', '/api/cmdhub/pending'),
  // { item: { ...card, stage_name, sections, documents, activity } }
  item: (c) => call('GET', `/api/cmdhub/items/${id(c)}`),
  // { url }
  locate,
  // -> { ref, party, amount_text, verb, from, to, message, pending }
  act: (c, action, { stage, reason, by, inputs }) =>
    call('POST', `/api/cmdhub/items/${id(c)}/${action}`, { stage, reason, by, inputs }),
  // No approveAll: each one is read before it is decided.
};
