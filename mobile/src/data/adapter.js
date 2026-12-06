import { REGISTRY } from './registry';

/* DATA ADAPTER — turns what the hub backend sends into what the screens show.

   The requests themselves are made by RTK Query (src/store/api.js); every
   answer passes through one of the functions here on its way into the store.
   The screens work with one item shape, so connecting a new software only
   needs a mapping in this file. */

const SOFTWARE_NAMES = Object.fromEntries(REGISTRY.map(sw => [sw.id, sw.name]));

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

// "in 18d" -> "in 18 days", "4d overdue" -> "4 days overdue"
const longDue = text =>
  String(text || '').replace(
    /\b(\d+)d\b/,
    (_, n) => `${n} ${n === '1' ? 'day' : 'days'}`,
  );

// Drop a leading symbol ("⏱ Auto-moved …"): the app fonts have no glyph for it
const plain = text => String(text || '').replace(/^[^A-Za-z0-9₹]+/, '');

const titleCase = text =>
  String(text || '')
    .toLowerCase()
    .replace(/(^|\s)\S/g, c => c.toUpperCase());

/* One LedgerTrace board card -> one approval item */
const fromLedgerTrace = card => {
  const tags = (card.tags || []).map(plain).filter(Boolean);
  if (card.process === 'ADVANCE') tags.push('ADVANCE');
  const split = !!card.balance_text; // part already released: show what is left
  const actions = card.actions || [];
  const approve = actions.find(a => a.k === 'approve');
  return {
    id: card.code,
    // What is shown as the item's reference (here, the same as its id)
    ref: card.code,
    stage: card.stage,
    note: card.part_label || '',
    party: card.vendor,
    amount: split ? card.invoice_total_text : card.amount_text,
    balance: split ? card.balance_text : '',
    // The figure a decision is about
    decides: card.payable_now_text || card.amount_text,
    auto: plain(card.pill),
    tags,
    type: [titleCase(card.process), card.category].filter(Boolean).join(' · '),
    due: card.due_text,
    dueLong: longDue(card.due_text),
    overdue: card.due_state === 'over',
    approve: approve ? approve.label : 'Approve',
    canReject: actions.some(a => a.k === 'reject'),
    canSendBack: true,
  };
};

// "2026-11-20T10:00:00+05:30" -> "20 Nov"
const shortDay = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : '';
};

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* One eDOS request (a test to add, or an edit to a live one) -> one approval
   item. There is no money to approve here, so the big figure on the card is
   the new test's MRP, or for an edit how many fields it changes. */
const fromEdos = card => {
  const create = card.action === 'create';
  const changes = count(card.change_count || 0, 'change', 'changes');
  const headline = create ? card.mrp_text || 'New test' : changes;
  const sent = shortDay(card.at);
  return {
    // The request's own number is what eDOS is asked to decide; the test
    // code is what a person recognises it by
    id: String(card.id),
    ref: card.code || `Request ${card.id}`,
    stage: card.stage,
    note: card.by ? `Requested by ${card.by}` : '',
    party: card.name,
    amount: headline,
    balance: '',
    decides: headline,
    // Above the big figure, and beside it on the details page
    eyebrow: create
      ? card.mrp_text
        ? 'NEW TEST · MRP'
        : 'NEW TEST'
      : 'EDIT TO A LIVE TEST',
    amountNote: create ? (card.mrp_text ? 'MRP' : '') : 'to approve',
    // "Slide to approve", not "Slide to approve ₹1,100": nothing is paid
    plainSlide: true,
    auto: card.note || '',
    tags: [
      create ? 'NEW TEST' : 'EDIT',
      card.variants ? `+${count(card.variants, 'LOCATION', 'LOCATIONS')}` : '',
      card.attachments ? count(card.attachments, 'FILE', 'FILES') : '',
      card.missing_test ? 'TEST DELETED' : '',
    ].filter(Boolean),
    type: create ? 'New test' : 'Edit',
    due: sent ? `Sent ${sent}` : '',
    dueLong: sent ? `Sent ${sent}` : '',
    dueLabel: 'SENT',
    overdue: false,
    approve: 'Approve',
    canReject: true,
    canSendBack: false,
  };
};

// "PO — purchase order" -> "Purchase order"; the others read as they are
const aimsKind = kind =>
  String(kind || '')
    .replace(/^.*— /, '')
    .replace(/^./, c => c.toUpperCase());

/* One item waiting in an AIMS approval queue (a purchase order, an indent, a
   new vendor …) -> one approval item. AIMS signs off in two steps, Verify then
   Approve: `stage` is the one this item waits for. One still at the first
   step (`canVerify`) can be verified only, or approved outright.
   Where AIMS sends no amount (a master record) the big figure is what kind
   of record it is. */
const fromAims = card => {
  const kind = aimsKind(card.kind);
  const verify = card.stage === 'verify';
  const headline = card.amount_text || kind;
  const sent = card.date ? `Sent ${card.date}` : '';
  return {
    // AIMS's own id for it: opaque, and safe to put in an address
    id: card.id,
    ref: card.ref,
    stage: card.stage,
    note: card.by ? `Raised by ${card.by}` : '',
    party: card.name || kind,
    amount: headline,
    balance: '',
    decides: headline,
    // Above the big figure, and beside it on the details page
    eyebrow: card.amount_text
      ? kind.toUpperCase()
      : verify
      ? 'TO VERIFY'
      : 'TO APPROVE',
    amountNote: card.amount_text ? (verify ? 'to verify' : 'to approve') : '',
    // "Slide to approve", not "Slide to approve ₹1,20,000": nothing is paid here
    plainSlide: true,
    auto: card.detail || '',
    tags: [
      card.urgent ? 'URGENT' : '',
      verify ? 'TO VERIFY' : 'TO APPROVE',
    ].filter(Boolean),
    type: kind,
    due: sent,
    dueLong: sent,
    dueLabel: 'SENT',
    overdue: false,
    approve: 'Approve',
    canVerify: !!card.can_verify,
    canReject: true,
    canSendBack: false,
  };
};

/* One item from Sales Pulse -> one approval item. Two kinds share the list:
   a contract in Pending Approval (the client has signed; it is approved and
   signed, or sent back) and a pricing request (approved or rejected). */
const fromSalesPulse = card => {
  const sent = shortDay(card.at);
  const due = sent ? `Sent ${sent}` : '';
  if (card.kind === 'contract') {
    const headline = card.amount_text || 'Contract';
    return {
      id: card.id,
      ref: card.ref,
      stage: card.stage,
      note: `${card.signed} of ${card.signatories} client ${card.signatories === 1 ? 'signatory has' : 'signatories have'} signed`,
      party: card.name || card.title,
      amount: headline,
      balance: '',
      decides: headline,
    eyebrow: card.amount_text ? 'CONTRACT VALUE' : 'CONTRACT',
    amountNote: '',
    plainSlide: true,
    dueLabel: 'SENT',
      // Approving signs it, and Sales Pulse asks for a live selfie to do that
      auto: 'Approving signs the contract as Party One, with your live selfie.',
      needsSelfie: !!card.needs_selfie,
      tags: ['CONTRACT', (card.type || '').toUpperCase()].filter(Boolean),
      type: card.title || 'Contract',
      due,
      dueLong: due,
      overdue: false,
      approve: 'Approve',
      canReject: false,
      canSendBack: true,
    };
  }
  const headline = card.amount_text || 'Pricing request';
  return {
    id: card.id,
    ref: card.ref,
    stage: card.stage,
    note: card.by ? `Raised by ${card.by}` : '',
    party: card.name || 'Pricing request',
    amount: headline,
    balance: '',
    decides: headline,
    eyebrow: card.amount_text ? 'PRICE QUOTE · A MONTH' : 'PRICE QUOTE',
    amountNote: card.amount_text ? 'a month' : '',
    plainSlide: true,
    dueLabel: 'SENT',
    auto: card.variant || '',
    tags: [
      (card.type || '').toUpperCase(),
      card.line_count ? `${card.line_count} ${card.line_count === 1 ? 'TEST' : 'TESTS'}` : '',
      card.code && card.code !== 'N/A' ? card.code : '',
    ].filter(Boolean),
    type: 'Pricing request',
    due,
    dueLong: due,
    overdue: false,
    approve: 'Approve',
    canReject: true,
    canSendBack: false,
  };
};

/* One TrustMark asset -> one approval item. The same asset moves through
   two tabs, and what the buttons do depends on the tab it is in:
     draft    Send for approval, or leave Feedback (it stays a draft)
     review   Approve, or Send back to the Version Tracker
   An asset has no amount: the card's figure is what kind of asset it is. */
const PRISM_FORWARD = { draft: 'Send for approval', review: 'Approve' };
const fromPrism = card => {
  const file = card.file || {};
  const draft = card.stage === 'draft';
  const added = card.date ? `Sent ${shortDay(card.date)}` : '';
  return {
    id: card.id,
    ref: [file.ext, `v${card.version}`].filter(Boolean).join(' · '),
    stage: card.stage,
    note: card.by ? `Uploaded by ${card.by}` : '',
    party: card.name,
    amount: card.type || 'Asset',
    balance: '',
    decides: card.name,
    // Above the big figure, and beside it on the details page
    eyebrow: (file.ext ? `${file.ext} · ` : '') + `VERSION ${card.version}`,
    amountNote: '',
    // nothing is paid here: the slide says what it does, not an amount
    plainSlide: true,
    dueLabel: 'ADDED',
    // the word on the second button in the Version Tracker
    rejectLabel: draft ? 'Feedback' : undefined,
    // where it is filed: "Demand Generation / Out-of-Home / Hoarding"
    auto: card.path || '',
    tags: [
      (card.dist || '').toUpperCase(),
      file.size || '',
      card.revisions > 1 ? `${card.revisions} FILES` : '',
      card.comments ? `${card.comments} ${card.comments === 1 ? 'COMMENT' : 'COMMENTS'}` : '',
      (card.flags || []).length ? 'FLAGGED' : '',
    ].filter(Boolean),
    type: card.type || 'Asset',
    due: added,
    dueLong: added,
    overdue: false,
    approve: PRISM_FORWARD[card.stage] || 'Approve',
    // feedback is the Version Tracker's second choice; Approval sends back
    canReject: draft,
    canSendBack: !draft,
  };
};

/* One item from Sales Pulse 2.0 -> one approval item. Seven kinds share the
   one shape (a price quote, a camp, a deal in the pipeline, a proposal, a
   credit limit, a partnering request, an Add Test request), and each says
   for itself what can be done with it: `actions` holds the words and the
   questions of every decision it allows (utils/decision.js). Where a kind
   has no amount the big figure is its `headline`. */
const SP2_KINDS = {
  quote: 'Special pricing',
  camp: 'Camp request',
  lead: 'Pipeline',
  proposal: 'Proposal',
  credit: 'Credit limit',
  partner: 'Partnering request',
  test: 'Add Test request',
  // ATS sends the same shape (see fromAts)
  round3: 'CMD round',
  ctc: 'Salary approval',
};
const sp2Actions = card => {
  const a = card.actions || {};
  const one = spec =>
    spec ? { ...spec, fields: spec.fields || [], reason: spec.reason || null } : null;
  return {
    approve: one(a.approve),
    sendback: one(a.sendback),
    reject: one(a.reject),
  };
};
const fromSalesPulse2 = card => {
  const kind = SP2_KINDS[card.kind] || 'Approval';
  const actions = sp2Actions(card);
  const headline = card.amount_text || card.headline || kind;
  const sent = shortDay(card.at);
  const due = sent ? `Sent ${sent}` : '';
  return {
    id: card.id,
    ref: card.ref || card.id,
    stage: card.stage,
    kind: card.kind,
    note: card.by ? `Raised by ${card.by}` : '',
    by: card.by || '',
    party: card.name || kind,
    amount: headline,
    balance: '',
    decides: headline,
    // Above the big figure, and beside it on the details page
    eyebrow: (card.type || kind).toUpperCase(),
    amountNote: card.amount_text ? card.amount_note || '' : '',
    headline: card.headline || '',
    // nothing is paid from here: the slide says what it does, not an amount
    plainSlide: true,
    dueLabel: 'SENT',
    // what the decision is about, in a line
    auto: card.need || card.sub || '',
    need: card.need || '',
    sub: card.sub || '',
    tags: (card.tags || []).map(t => String(t).toUpperCase()).filter(Boolean),
    type: card.type || kind,
    due,
    dueLong: due,
    overdue: false,
    // the item's own words on its buttons
    approve: (actions.approve && actions.approve.label) || 'Approve',
    backLabel: (actions.sendback && actions.sendback.label) || undefined,
    rejectLabel: (actions.reject && actions.reject.label) || undefined,
    actions,
    canApprove: !!actions.approve,
    canReject: !!actions.reject,
    canSendBack: !!actions.sendback,
  };
};

/* One candidate from ATS (Round 3, or a salary to approve). ATS sends the
   same shape as Sales Pulse 2.0; only the line saying who it came from reads
   differently (a candidate is not "raised"). */
const fromAts = card => ({
  ...fromSalesPulse2(card),
  note: card.by ? `Sent by ${card.by}` : '',
});

const MAPPERS = {
  ledgertrace: fromLedgerTrace,
  edos: fromEdos,
  aims: fromAims,
  sp365: fromSalesPulse,
  prism: fromPrism,
  sp2: fromSalesPulse2,
  ats: fromAts,
};

/** One software's pending answer ->
    { total, stages: { [key]: { count, valueText, items } } } */
export function pendingFrom(swId, data) {
  const map = MAPPERS[swId] || (card => card);
  const stages = {};
  const list = (data && data.stages) || [];
  list.forEach(st => {
    stages[st.key] = {
      count: st.count,
      valueText: st.value_text || '',
      items: (st.items || []).map(map),
    };
  });
  return {
    total: (data && data.pending && data.pending.total) || 0,
    stages,
  };
}

// "2026-11-21" -> "21 Nov 2026"
const niceDate = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
};

/* One LedgerTrace document in full -> what the details view shows */
const detailFromLedgerTrace = inv => {
  const tds = (inv.tds || []).reduce(
    (n, row) => n + (Number(row.amount) || 0),
    0,
  );
  const rows = [
    ['Reference', inv.code],
    ["Supplier's document no.", inv.supplier_ref],
    ['Order reference', inv.po && inv.po !== '—' ? inv.po : ''],
    ['Invoice date', niceDate(inv.inv_date)],
    ['Due', [niceDate(inv.due_date), inv.due_text].filter(Boolean).join(' · ')],
    ['Base amount', inv.taxable_text],
    [inv.gst_label || 'GST', inv.gst_text],
    ['Invoice total', inv.invoice_total_text],
    ['TDS withheld', tds ? `₹${Math.round(tds).toLocaleString('en-IN')}` : ''],
    ['Net payable', inv.net_payable_text],
    [
      'Already paid',
      inv.paid_text && inv.paid_text !== '₹0' ? inv.paid_text : '',
    ],
    ['To approve now', inv.payable_now_text],
    ['Category', inv.category],
    ['Department', inv.department],
    ['Came from', inv.source],
  ];
  return {
    id: inv.code,
    party: inv.vendor,
    stageName: inv.stage_name,
    facts: rows.filter(([, value]) => value),
    notes: inv.notes || '',
    // Each can be opened by its id
    documents: (inv.documents || []).map(d => ({
      id: d.id,
      name: d.name,
      group: d.group || '',
      size: d.size || '',
      source: d.source || '',
    })),
    documentsNote: inv.documents_note || '',
    activity: (inv.activity || [])
      .slice(0, 8)
      .map(a => ({ at: a.at, who: a.who, msg: a.msg })),
  };
};

/* One eDOS request in full -> what the details view shows: every field it
   sets (for an edit, what the catalogue holds now and what it would become),
   why it was asked for, and its attached files */
const detailFromEdos = req => {
  const edit = req.action !== 'create';
  return {
    id: String(req.id),
    party: req.name,
    stageName: req.stage_name,
    factsTitle: edit ? 'What changes' : 'What it sets',
    facts: (req.changes || []).map(c => [
      c.field,
      edit ? `${c.from || '—'}  →  ${c.to || '—'}` : c.to,
    ]),
    notes: [req.note, req.by ? `Requested by ${req.by}.` : '']
      .filter(Boolean)
      .join('\n'),
    documents: (req.documents || []).map(d => ({
      id: d.id,
      name: d.name,
      group: d.group || '',
      size: d.size || '',
      source: d.source || '',
    })),
    documentsNote: '',
    activity: [],
  };
};

/* One AIMS item in full -> what the details view shows: the record's own
   fields, then its lines (the items on an order or an indent), and who has
   signed it so far. AIMS keeps its attached files to itself. */
const detailFromAims = item => {
  const lines = (item.lines || []).map((text, i) => [`Line ${i + 1}`, text]);
  if (item.more_lines) {
    lines.push(['More lines', `${item.more_lines} more in AIMS`]);
  }
  return {
    id: item.id,
    party: item.name || aimsKind(item.kind),
    stageName: item.stage_name,
    factsTitle: 'Details',
    facts: [...(item.facts || []).map(f => [f.label, f.value]), ...lines],
    notes: [item.notes, item.by ? `Raised by ${item.by}.` : '']
      .filter(Boolean)
      .join('\n'),
    documents: [],
    documentsNote: 'Files attached in AIMS are opened there.',
    activity: (item.activity || [])
      .slice(0, 8)
      .map(a => ({ at: a.at, who: a.who, msg: a.msg })),
  };
};

/* One Sales Pulse item in full -> what the details view shows: its own
   fields, then for a pricing request each test with the price listed and the
   price asked. A contract carries the contract itself, as a PDF. */
const detailFromSalesPulse = item => {
  const lines = (item.lines || []).map((text, i) => [`Test ${i + 1}`, text]);
  return {
    id: item.id,
    ref: item.ref,
    party: item.name || item.title || '',
    stageName: item.stage_name,
    factsTitle: 'Details',
    facts: [...(item.facts || []).map(f => [f.label, f.value]), ...lines],
    notes: item.notes || '',
    documents: (item.documents || []).map(d => ({
      id: d.id,
      name: d.name,
      group: d.group || '',
      size: d.size || '',
      source: d.source || '',
    })),
    documentsNote:
      item.kind === 'contract'
        ? 'Read the contract before you sign it: approving applies your signature to every page.'
        : '',
    activity: (item.activity || []).slice(0, 8).map(a => ({ at: a.at, who: a.who, msg: a.msg })),
    canSendBack: item.kind === 'contract',
  };
};

/* One TrustMark asset in full -> what the details view shows: the file
   itself (shown in place where it can be), where it is filed and how it may
   be used, every file in its history, and the feedback thread. */
const detailFromPrism = item => ({
  id: item.id,
  ref: [item.file && item.file.ext, `v${item.version}`].filter(Boolean).join(' · '),
  party: item.name,
  stageName: item.stage_name,
  factsTitle: 'About this asset',
  facts: [
    ...(item.flags || []).map(why => ['Governance flag', why]),
    ...(item.facts || []).map(f => [f.label, f.value]),
  ],
  notes: '',
  // the current file, straight from TrustMark's storage: kind, url, poster
  preview: item.preview || null,
  documentsTitle: 'Files and revisions',
  documents: (item.documents || []).map(d => ({
    id: d.id,
    name: d.name,
    group: d.group || '',
    size: d.size || '',
    source: d.by || '',
    // image | pdf | video | audio open in place; a zip is looked inside;
    // anything else is downloaded
    kind: d.kind || 'file',
    note: d.note || '',
  })),
  documentsNote: '',
  activity: (item.activity || []).slice(0, 12).map(a => ({ at: a.at, who: a.who, msg: a.msg })),
  canSendBack: item.stage !== 'draft',
});

/* One Sales Pulse 2.0 item in full -> what the details view shows. Sales
   Pulse sends the page as it shows it there, in sections of three kinds:
     { title, rows: [{ label, value, sub }] }                 a list of facts
     { title, blocks: [{ title, badge, tone, lines }], note } small cards
     { title, text }                                          a paragraph
   They are kept in its order; empty ones are left out. */
const sp2Section = sec => {
  const title = String(sec.title || '');
  if (Array.isArray(sec.rows)) {
    const rows = sec.rows
      .filter(r => r && (r.value || r.value === 0))
      .map(r => ({
        label: String(r.label || ''),
        value: String(r.value),
        sub: r.sub ? String(r.sub) : '',
      }));
    return rows.length ? { kind: 'rows', title, rows } : null;
  }
  if (Array.isArray(sec.blocks)) {
    const blocks = sec.blocks.filter(Boolean).map(b => ({
      title: String(b.title || ''),
      badge: b.badge ? String(b.badge) : '',
      tone: ['ok', 'bad', 'warn'].includes(b.tone) ? b.tone : '',
      lines: (b.lines || []).map(l => String(l || '').trim()).filter(Boolean),
    }));
    const note = sec.note ? String(sec.note) : '';
    return blocks.length || note ? { kind: 'blocks', title, blocks, note } : null;
  }
  const text = String(sec.text || '').trim();
  return text ? { kind: 'text', title, text } : null;
};
const detailFromSalesPulse2 = item => {
  const card = fromSalesPulse2(item);
  return {
    id: item.id,
    ref: card.ref,
    party: card.party,
    stageName: item.stage_name || '',
    // the old one-list view is not used for these: the sections are
    facts: [],
    sections: (item.sections || []).map(sec => sp2Section(sec || {})).filter(Boolean),
    notes: '',
    documents: (item.documents || []).map(d => ({
      id: d.id,
      name: d.name,
      group: d.group || '',
      size: d.size || '',
      source: d.source || '',
    })),
    documentsNote: '',
    activity: (item.activity || [])
      .slice(0, 12)
      .map(a => ({ at: a.at, who: a.who, msg: a.msg })),
    // as fresh as this answer: the list's copy may be a moment older
    actions: card.actions,
    canReject: card.canReject,
    canSendBack: card.canSendBack,
  };
};

const DETAIL_MAPPERS = {
  ledgertrace: detailFromLedgerTrace,
  edos: detailFromEdos,
  aims: detailFromAims,
  sp365: detailFromSalesPulse,
  prism: detailFromPrism,
  sp2: detailFromSalesPulse2,
  // the same sections, documents and actions
  ats: detailFromSalesPulse2,
};

/** One item's full answer ->
      { id, party, facts, factsTitle?, notes, documents, activity }
    Each source names the item differently in its answer. */
export function detailFrom(swId, data) {
  const map = DETAIL_MAPPERS[swId];
  const item = data && (data.invoice || data.request || data.item);
  return map && item ? map(item) : null;
}

/** The saved decisions answer -> rows for the History tab, newest first */
export function historyFrom(data) {
  return ((data && data.items) || []).map(d => ({
    ts: d.at,
    sw: SOFTWARE_NAMES[d.software] || d.software,
    id: d.ref,
    party: d.party,
    amount: d.amount,
    verb: d.verb,
    reason: d.reason || '',
  }));
}

/** One page of what the hub announced ->
      { items, hasMore, unread } for the Notifications page, newest first.
    kind 'arrival' = a new approval reached the CMD; 'reminder' = the
    15-minute reminder of what was pending. `unread` counts the whole list. */
export function notificationsFrom(data) {
  return {
    items: notificationRows(data),
    hasMore: !!(data && data.has_more),
    unread: (data && data.unread) || 0,
  };
}

const notificationRows = data =>
  ((data && data.items) || []).map(n => ({
    id: n.id,
    kind: n.kind === 'reminder' ? 'reminder' : 'arrival',
    swId: n.software || null,
    sw: n.software ? SOFTWARE_NAMES[n.software] || n.software : '',
    ref: n.ref || '',
    title: n.title || '',
    body: n.body || '',
    read: !!n.read,
    ts: n.at,
  }));

/** A login / me answer -> the session kept in the store */
export function sessionFrom(token, user) {
  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: 'Chairman & Managing Director',
    },
  };
}
