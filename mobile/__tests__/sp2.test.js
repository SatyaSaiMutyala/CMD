/**
 * Sales Pulse 2.0: items that say for themselves what can be done with them.
 * The mapping into the app's one item shape, and the checks the confirm sheet
 * makes on the phone before a decision is sent.
 *
 * @format
 */

import { detailFrom, pendingFrom } from '../src/data/adapter';
import { findSoftware } from '../src/data/registry';
import {
  actionOf,
  checkDecision,
  fieldError,
  needsSheet,
  slideLabel,
  startValues,
} from '../src/utils/decision';

const action = (label, more = {}) => ({
  label,
  title: label.toUpperCase(),
  to: 'Next desk',
  fine: 'It is recorded against your name.',
  done: 'Done.',
  reason: null,
  fields: [],
  ...more,
});

const TEST_CARD = {
  id: 'test.TR-0007',
  stage: 'test',
  kind: 'test',
  ref: 'TR-0007',
  name: 'Anti-TPO Panel',
  by: 'Asha Rao',
  at: '2026-11-28',
  amount_text: '',
  headline: '02 · Operations',
  need: 'Operations desk review',
  type: 'Add Test request',
  tags: ['New to eDOS'],
  actions: {
    approve: action('Approve', {
      fields: [
        {
          key: 'score',
          label: 'Feasibility & scope score (of 15)',
          type: 'number',
          required: true,
          min: 0,
          max: 15,
          missing: 'Enter your Feasibility & scope score, 0 to 15.',
        },
      ],
    }),
    sendback: action('Send back', {
      reason: { label: 'Why', required: true, missing: 'Add a short note.' },
    }),
    reject: null,
  },
};

const CREDIT_CARD = {
  id: 'credit.CLR-1001',
  stage: 'credit',
  kind: 'credit',
  ref: 'CLR-1001',
  name: 'SRI CHAKRA HOSPITAL',
  by: 'Gururaja P Devadiga',
  at: '2026-11-28T10:00:00+05:30',
  amount_text: '₹60,000',
  amount_note: 'new limit',
  actions: {
    approve: action('Approve', {
      reason: { label: 'Note (optional)', required: false },
    }),
    sendback: null,
    reject: action('Decline'),
  },
};

test('the registry lists Sales Pulse 2.0 with its seven kinds', () => {
  const sw = findSoftware('sp2');
  expect(sw.name).toBe('Sales Pulse 2.0');
  expect(sw.connected).toBe(true);
  expect(sw.stages.map(st => st.key)).toEqual([
    'quote',
    'camp',
    'lead',
    'proposal',
    'credit',
    'partner',
    'test',
  ]);
});

test('a card keeps its own actions, and its buttons follow them', () => {
  const { total, stages } = pendingFrom('sp2', {
    pending: { test: 1, credit: 1, total: 2 },
    stages: [
      { key: 'test', name: 'Add Test Requests', count: 1, items: [TEST_CARD] },
      { key: 'credit', name: 'Credit Limits', count: 1, items: [CREDIT_CARD] },
    ],
  });
  expect(total).toBe(2);

  const t = stages.test.items[0];
  expect(t.id).toBe('test.TR-0007');
  expect(t.ref).toBe('TR-0007');
  expect(t.party).toBe('Anti-TPO Panel');
  // no amount: the headline is the big figure, with nothing beside it
  expect(t.amount).toBe('02 · Operations');
  expect(t.decides).toBe('02 · Operations');
  expect(t.amountNote).toBe('');
  expect(t.note).toBe('Raised by Asha Rao');
  expect(t.due).toBe('Sent 28 Nov');
  expect(t.auto).toBe('Operations desk review');
  expect(t.tags).toEqual(['NEW TO EDOS']);
  expect(t.plainSlide).toBe(true);
  expect(t.canReject).toBe(false);
  expect(t.canSendBack).toBe(true);
  expect(t.backLabel).toBe('Send back');
  expect(t.actions.approve.fields[0].max).toBe(15);

  const c = stages.credit.items[0];
  expect(c.amount).toBe('₹60,000');
  expect(c.amountNote).toBe('new limit');
  expect(c.canReject).toBe(true);
  expect(c.canSendBack).toBe(false);
  expect(c.rejectLabel).toBe('Decline');
  expect(c.approve).toBe('Approve');
});

test('the details keep the sections in order and drop what is empty', () => {
  const detail = detailFrom('sp2', {
    item: {
      ...TEST_CARD,
      stage_name: 'Add Test Requests',
      sections: [
        {
          title: 'Request',
          rows: [
            { label: 'Stage', value: '02 · Operations', sub: 'since 2 days' },
            { label: 'Nothing', value: '' },
          ],
        },
        {
          title: 'B · Parameters · 2',
          blocks: [
            { title: 'Anti-TPO', badge: '₹650', tone: 'ok', lines: ['ATA guideline', ''] },
            { title: 'Anti-TG', badge: 'Issue', tone: 'odd', lines: [] },
          ],
          note: 'We win this on Turnaround time.',
        },
        { title: 'Purpose', text: 'Thyroid antibody screening.' },
        { title: 'Empty', text: '  ' },
        { title: 'No rows', rows: [] },
      ],
      documents: [{ id: 'gst', name: 'gst.pdf', group: 'GST Certificate', size: '12 KB' }],
      activity: [{ at: '28 Nov', who: 'Asha Rao', msg: 'Submitted' }],
    },
  });
  expect(detail.stageName).toBe('Add Test Requests');
  expect(detail.facts).toEqual([]);
  expect(detail.sections.map(sec => [sec.kind, sec.title])).toEqual([
    ['rows', 'Request'],
    ['blocks', 'B · Parameters · 2'],
    ['text', 'Purpose'],
  ]);
  expect(detail.sections[0].rows).toEqual([
    { label: 'Stage', value: '02 · Operations', sub: 'since 2 days' },
  ]);
  expect(detail.sections[1].blocks[0]).toEqual({
    title: 'Anti-TPO',
    badge: '₹650',
    tone: 'ok',
    lines: ['ATA guideline'],
  });
  expect(detail.sections[1].blocks[1].tone).toBe('');
  expect(detail.sections[1].note).toBe('We win this on Turnaround time.');
  expect(detail.documents[0]).toMatchObject({ id: 'gst', group: 'GST Certificate' });
  expect(detail.activity).toEqual([{ at: '28 Nov', who: 'Asha Rao', msg: 'Submitted' }]);
  expect(detail.canSendBack).toBe(true);
  expect(detail.canReject).toBe(false);
  expect(detail.actions.sendback.reason.required).toBe(true);
});

test('each sheet type finds the item’s own action, or none', () => {
  const item = pendingFrom('sp2', {
    stages: [{ key: 'test', count: 1, items: [TEST_CARD] }],
  }).stages.test.items[0];
  expect(actionOf(item, 'approve').label).toBe('Approve');
  expect(actionOf(item, 'back').label).toBe('Send back');
  expect(actionOf(item, 'reject')).toBeNull();
  expect(actionOf(item, 'verify')).toBeNull();
  // every other software: no actions on the item at all
  expect(actionOf({ id: 'INS-1' }, 'approve')).toBeNull();

  expect(needsSheet(actionOf(item, 'approve'))).toBe(true);
  expect(needsSheet(actionOf(item, 'back'))).toBe(true);
  expect(needsSheet(action('Approve'))).toBe(false);
  expect(needsSheet(null)).toBe(false);
});

test('a number is asked for, kept in range and sent as a number', () => {
  const spec = TEST_CARD.actions.approve;
  expect(startValues(spec)).toEqual({ score: '' });

  const empty = checkDecision(spec, startValues(spec), '');
  expect(empty.ok).toBe(false);
  expect(empty.first).toBe('score');
  expect(empty.errors.score).toBe('Enter your Feasibility & scope score, 0 to 15.');

  expect(checkDecision(spec, { score: '16' }, '').ok).toBe(false);
  expect(checkDecision(spec, { score: 'abc' }, '').ok).toBe(false);

  const good = checkDecision(spec, { score: ' 12 ' }, '');
  expect(good.ok).toBe(true);
  expect(good.inputs).toEqual({ score: 12 });
  expect(checkDecision(spec, { score: '0' }, '').inputs).toEqual({ score: 0 });

  // without the source's own sentence, the range is said
  expect(fieldError({ key: 'n', type: 'number', min: 0, max: 20 }, '25')).toBe(
    'Enter a number, 0 to 20.',
  );
});

test('boxes, a choice and a required note are all checked before sending', () => {
  const spec = action('Verify & send', {
    reason: { label: 'What is wrong?', required: true, missing: 'Add a remark first.' },
    fields: [
      { key: 'vc_nm', label: 'Name matches', type: 'check', required: true, missing: 'Tick every item first.' },
      { key: 'vdc', label: 'I declare', type: 'check', required: true },
      { key: 'issue', label: 'Which item?', type: 'choice', required: true, options: ['GST', 'PAN'], missing: 'Choose the item.' },
      { key: 'limit', label: 'Cost limit', type: 'number', min: 0 },
      { key: 'more', label: 'Anything else', type: 'text' },
    ],
  });
  expect(startValues(spec)).toEqual({ vc_nm: false, vdc: false, issue: '', limit: '', more: '' });

  const none = checkDecision(spec, startValues(spec), '  ');
  expect(none.ok).toBe(false);
  expect(none.first).toBe('vc_nm');
  expect(none.errors).toEqual({
    vc_nm: 'Tick every item first.',
    vdc: 'Tick this before you continue.',
    issue: 'Choose the item.',
    reason: 'Add a remark first.',
  });
  expect(none.inputs).toBeUndefined();

  // a choice that is not one of the options is not accepted
  expect(fieldError(spec.fields[2], 'Aadhaar')).toBe('Choose the item.');

  const all = checkDecision(
    spec,
    { vc_nm: true, vdc: true, issue: 'PAN', limit: '', more: ' see mail ' },
    ' PAN is of another firm. ',
  );
  expect(all.ok).toBe(true);
  expect(all.reason).toBe('PAN is of another firm.');
  // only what was answered travels: the empty optional number is left out
  expect(all.inputs).toEqual({ vc_nm: true, vdc: true, issue: 'PAN', more: 'see mail' });
});

test('a decision that asks for nothing sends no inputs', () => {
  const said = checkDecision(action('Approve'), {}, '');
  expect(said).toMatchObject({ ok: true, first: null, inputs: undefined, reason: '' });
  // an optional note is never an error
  expect(checkDecision(CREDIT_CARD.actions.approve, {}, '').ok).toBe(true);
});

test('the slider says what it does, in the item’s words', () => {
  expect(slideLabel(action('Approve'))).toBe('Slide to approve');
  expect(slideLabel(action('Verify & send'))).toBe('Slide to verify & send');
  expect(slideLabel(action('Endorse & send to CFO'))).toBe('Slide to confirm');
  expect(slideLabel(null)).toBe('Slide to confirm');
});
