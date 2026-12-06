// ATS — TrustLab's hiring system. Two of the places a candidate waits for the
// CMD there are read and decided here, through its own /api/cmdhub/*
// endpoints (see app/Support/CmdHub/CmdHub.php in that project):
//
//   round3   CMD Round      Round 3, Management Selection: select the
//                           candidate (a recommendation, the ratings and the
//                           strengths observed) or reject with a reason
//   ctc      CTC Approval   the salary HR negotiated: approve it, send it
//                           back to HR to re-negotiate, or reject
//
// Each item says for itself what can be done with it and what each decision
// needs: the apps ask for exactly that, and it travels with the decision as
// `inputs`. ATS checks it again with its own rules.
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

const NAME = 'ATS';
const configured = () => Boolean(env.ats.url && env.ats.key);
const base = () => env.ats.url.replace(/\/+$/, '');

const call = async (method, path, body) => {
  if (!configured()) throw new SourceError(503, `${NAME} is not connected on this server yet.`);
  let res;
  try {
    res = await fetch(base() + path, {
      method,
      headers: {
        'X-Api-Key': env.ats.key,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(env.ats.timeoutMs),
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
  // Our own key being wrong, or ATS having no CMD login to act as, is a
  // server problem, not something the CMD can fix from the app.
  if (res.status === 401 || res.status === 503) {
    console.error(`[ats] ${method} ${path} -> ${res.status}: ${data && data.error}`);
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

// The candidate's resume is kept by ATS, which hands out a link of its own
// that works for fifteen minutes: the browser is sent straight there.
const locate = async (c, docId) => {
  const said = await call('GET', `/api/cmdhub/items/${id(c)}/file-url?doc=${encodeURIComponent(String(docId))}`);
  return { url: said.url };
};

module.exports = {
  id: 'ats',
  SourceError,
  configured,
  actions: ['approve', 'reject', 'sendback'],
  // strengths observed and reasons are written out in full
  reasonMax: 2000,
  // { pending: { round3, ctc, total }, stages: [{ key, name, count, items: [...] }] }
  pending: () => call('GET', '/api/cmdhub/pending'),
  // { item: { ...card, stage_name, sections, documents, activity } }
  item: (c) => call('GET', `/api/cmdhub/items/${id(c)}`),
  // { url }
  locate,
  // -> { ref, party, amount_text, verb, from, to, message, pending }
  act: (c, action, { stage, reason, by, inputs }) =>
    call('POST', `/api/cmdhub/items/${id(c)}/${action}`, { stage, reason, by, inputs }),
  // No approveAll: each candidate is read before being decided.
};
