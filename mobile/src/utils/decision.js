/* What a decision asks for, where the item says so itself (Sales Pulse 2.0).

   An item there carries `actions`: { approve, sendback, reject }, each null
   or
     { label, title, to, fine, done,
       reason: { label, required, missing?, placeholder? } | null,
       fields: [{ key, label, type: 'check' | 'number' | 'choice' | 'text',
                  required?, min?, max?, options?, hint?, missing? }] }

   The sheet asks for exactly that, checks it on the phone with the rules
   below, and sends the answers as `inputs` (a flat object, one value per
   field). Sales Pulse checks every one again with its own rules. */

// The sheet's own name for a decision -> the item's
const ACTION_KEYS = { approve: 'approve', back: 'sendback', reject: 'reject' };

/** The item's own description of one decision, or null where it has none
    (every other software: the stage's wording is used instead) */
export function actionOf(item, type) {
  const key = ACTION_KEYS[type];
  const spec = item && item.actions && key ? item.actions[key] : null;
  return spec || null;
}

/** Does this decision need something from the CMD before it is sent? */
export function needsSheet(spec) {
  return !!(spec && (spec.reason || (spec.fields || []).length));
}

/** Every field as it stands before anything is entered */
export function startValues(spec) {
  const out = {};
  ((spec && spec.fields) || []).forEach(f => {
    out[f.key] = f.type === 'check' ? false : '';
  });
  return out;
}

const DEFAULT_MISSING = {
  check: 'Tick this before you continue.',
  number: 'Enter a number.',
  choice: 'Choose one.',
  text: 'Fill this in.',
};

/** "0 to 15", "at least 0", "up to 15" */
const range = f => {
  const lo = Number.isFinite(f.min);
  const hi = Number.isFinite(f.max);
  if (lo && hi) return `${f.min} to ${f.max}`;
  if (lo) return `${f.min} or more`;
  return hi ? `${f.max} or less` : '';
};

/** What is wrong with one field's value, or '' */
export function fieldError(f, value) {
  const missing = f.missing || DEFAULT_MISSING[f.type] || 'Fill this in.';
  if (f.type === 'check') return f.required && !value ? missing : '';
  const text = String(
    value === undefined || value === null ? '' : value,
  ).trim();
  if (!text) return f.required ? missing : '';
  if (f.type === 'number') {
    const n = Number(text);
    const out =
      !Number.isFinite(n) ||
      (Number.isFinite(f.min) && n < f.min) ||
      (Number.isFinite(f.max) && n > f.max);
    if (out)
      return f.missing || `Enter a number, ${range(f)}.`.replace(', .', '.');
  }
  if (f.type === 'choice' && !(f.options || []).includes(text)) return missing;
  return '';
}

/** Checks everything the decision asks for.
      -> { ok, errors: { [field key | 'reason']: text }, first, reason, inputs }
    `first` is the key of the first thing wrong, in the order shown.
    `inputs` holds only what was answered: a box left unticked and a field
    left empty are not sent. */
export function checkDecision(spec, values, reason) {
  const errors = {};
  const inputs = {};
  let first = null;
  const fail = (key, text) => {
    errors[key] = text;
    if (!first) first = key;
  };
  ((spec && spec.fields) || []).forEach(f => {
    const value = (values || {})[f.key];
    const wrong = fieldError(f, value);
    if (wrong) {
      fail(f.key, wrong);
      return;
    }
    if (f.type === 'check') {
      if (value) inputs[f.key] = true;
      return;
    }
    const text = String(
      value === undefined || value === null ? '' : value,
    ).trim();
    if (!text) return;
    inputs[f.key] = f.type === 'number' ? Number(text) : text;
  });
  const text = String(reason || '').trim();
  if (spec && spec.reason && spec.reason.required && !text) {
    fail('reason', spec.reason.missing || 'Write a note first.');
  }
  return {
    ok: !first,
    errors,
    first,
    reason: text,
    inputs: Object.keys(inputs).length ? inputs : undefined,
  };
}

/** "Verify & send" -> "Slide to verify & send"; a long label keeps the
    slider readable */
export function slideLabel(spec) {
  const label = String((spec && spec.label) || '').trim();
  if (!label || label.length > 20) return 'Slide to confirm';
  return `Slide to ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}
