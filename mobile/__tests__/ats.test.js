/**
 * ATS (hiring): a candidate at Round 3, and a salary waiting for approval.
 * The mapping into the app's one item shape, and the checks the confirm sheet
 * makes on the phone before a decision is sent.
 *
 * @format
 */

import { detailFrom, pendingFrom } from '../src/data/adapter';
import { findSoftware } from '../src/data/registry';
import { actionOf, checkDecision, needsSheet, startValues } from '../src/utils/decision';

const ROUND3 = {
  id: 'round3.CAN-10421',
  stage: 'round3',
  kind: 'round3',
  ref: 'CAN-10421',
  name: 'Ravi Teja',
  by: 'Kavya Rao',
  at: '2026-11-28',
  amount_text: '',
  headline: 'Round 3',
  need: 'Select or reject the candidate',
  sub: 'Senior Biochemist · Biochemistry',
  type: 'Round 3 · Management Selection',
  tags: [],
  actions: {
    approve: {
      label: 'Select',
      title: 'SELECT AT ROUND 3',
      to: 'HR Final · salary negotiation',
      fine: 'Your scorecard is saved in ATS.',
      done: 'HR has been told.',
      reason: { label: 'Key strengths observed', required: true, missing: 'Write the key strengths you observed.' },
      fields: [
        { key: 'recommendation', label: 'Recommendation', type: 'choice', required: true, options: ['Strong Hire', 'Hire', 'Maybe'], missing: 'Choose your recommendation.' },
        { key: 'r1', label: 'Strategic Thinking (1 to 5)', type: 'number', required: true, min: 1, max: 5, missing: 'Rate “Strategic Thinking” from 1 to 5.' },
        { key: 'concerns', label: 'Areas of concern (optional)', type: 'text', required: false },
      ],
    },
    sendback: null,
    reject: {
      label: 'Reject',
      title: 'Reject at Round 3',
      to: 'Rejected',
      fine: '',
      done: '',
      reason: { label: 'Why is the candidate not selected?', required: true },
      fields: [],
    },
  },
};
const CTC = {
  id: 'ctc.CAN-10500',
  stage: 'ctc',
  kind: 'ctc',
  ref: 'CAN-10500',
  name: 'Meena Iyer',
  by: 'Anitha K',
  at: '2026-11-29',
  amount_text: '₹7.5 LPA',
  amount_note: 'offered CTC',
  headline: 'CTC review',
  type: 'Salary (CTC) approval',
  actions: {
    approve: { label: 'Approve CTC', title: 'APPROVE CTC', to: 'Offer', fine: '', done: '', reason: null, fields: [] },
    sendback: { label: 'Re-negotiate', title: 'Re-negotiate', to: 'HR', fine: '', done: '', reason: { label: 'Note to HR (optional)', required: false }, fields: [] },
    reject: { label: 'Reject', title: 'Reject', to: 'Rejected', fine: '', done: '', reason: { label: 'Reason (optional)', required: false }, fields: [] },
  },
};

const items = () =>
  pendingFrom('ats', {
    pending: { round3: 1, ctc: 1, total: 2 },
    stages: [
      { key: 'round3', name: 'CMD Round', count: 1, items: [ROUND3] },
      { key: 'ctc', name: 'CTC Approval', count: 1, items: [CTC] },
    ],
  });

test('the registry lists ATS with its two stages', () => {
  const sw = findSoftware('ats');
  expect(sw.name).toBe('ATS');
  expect(sw.connected).toBe(true);
  expect(sw.stages.map(st => [st.key, st.label])).toEqual([
    ['round3', 'CMD Round'],
    ['ctc', 'CTC Approval'],
  ]);
});

test('a candidate and a salary become cards with their own buttons', () => {
  const { total, stages } = items();
  expect(total).toBe(2);

  const r = stages.round3.items[0];
  expect(r.id).toBe('round3.CAN-10421');
  expect(r.ref).toBe('CAN-10421');
  expect(r.party).toBe('Ravi Teja');
  expect(r.amount).toBe('Round 3');
  expect(r.note).toBe('Sent by Kavya Rao');
  expect(r.eyebrow).toBe('ROUND 3 · MANAGEMENT SELECTION');
  expect(r.approve).toBe('Select');
  expect(r.canApprove).toBe(true);
  expect(r.canSendBack).toBe(false);
  expect(r.canReject).toBe(true);

  const c = stages.ctc.items[0];
  expect(c.amount).toBe('₹7.5 LPA');
  expect(c.amountNote).toBe('offered CTC');
  expect(c.note).toBe('Sent by Anitha K');
  expect(c.approve).toBe('Approve CTC');
  expect(c.backLabel).toBe('Re-negotiate');
  expect(c.canSendBack).toBe(true);
});

test('selecting asks for the whole scorecard before anything is sent', () => {
  const r = items().stages.round3.items[0];
  const spec = actionOf(r, 'approve');
  expect(needsSheet(spec)).toBe(true);
  expect(actionOf(r, 'back')).toBeNull();

  const empty = checkDecision(spec, startValues(spec), '');
  expect(empty.ok).toBe(false);
  expect(empty.errors.recommendation).toBe('Choose your recommendation.');
  expect(empty.errors.r1).toBe('Rate “Strategic Thinking” from 1 to 5.');

  expect(checkDecision(spec, { recommendation: 'Hire', r1: '6', concerns: '' }, 'Strong.').ok).toBe(false);
  // the strengths are the required note
  expect(checkDecision(spec, { recommendation: 'Hire', r1: '4', concerns: '' }, '  ').ok).toBe(false);

  const good = checkDecision(spec, { recommendation: 'Hire', r1: '4', concerns: 'None.' }, 'Clear thinker.');
  expect(good.ok).toBe(true);
  expect(good.inputs).toMatchObject({ recommendation: 'Hire', r1: 4, concerns: 'None.' });

  // rejecting needs only its reason
  const reject = actionOf(r, 'reject');
  expect(checkDecision(reject, startValues(reject), '').ok).toBe(false);
  expect(checkDecision(reject, startValues(reject), 'Not ready to lead.').ok).toBe(true);
});

test('a salary can be approved outright, and re-negotiated without a note', () => {
  const c = items().stages.ctc.items[0];
  expect(needsSheet(actionOf(c, 'approve'))).toBe(false);
  const back = actionOf(c, 'back');
  expect(back.label).toBe('Re-negotiate');
  expect(checkDecision(back, startValues(back), '').ok).toBe(true);
});

test('the details carry the sections and the resume', () => {
  const detail = detailFrom('ats', {
    item: {
      ...ROUND3,
      stage_name: 'CMD Round',
      sections: [
        { title: 'Candidate', rows: [{ label: 'Experience', value: '8 yrs' }, { label: 'Notice', value: '' }] },
        { title: 'Rounds so far', blocks: [{ title: 'Round 2 · Kavya Rao', badge: 'Hire', tone: 'ok', lines: ['Ratings: Domain Knowledge 4'] }] },
      ],
      documents: [{ id: 'resume', name: 'ravi.pdf', group: 'Resume', size: '' }],
      activity: [],
    },
  });
  expect(detail.stageName).toBe('CMD Round');
  expect(detail.sections.map(sec => [sec.kind, sec.title])).toEqual([
    ['rows', 'Candidate'],
    ['blocks', 'Rounds so far'],
  ]);
  expect(detail.sections[0].rows).toHaveLength(1);
  expect(detail.sections[1].blocks[0].badge).toBe('Hire');
  expect(detail.documents[0]).toMatchObject({ id: 'resume', group: 'Resume' });
  expect(detail.canSendBack).toBe(false);
  expect(detail.actions.approve.fields).toHaveLength(3);
});
