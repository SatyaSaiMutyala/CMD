// Searching one software's waiting list: GET /api/software/:software/pending?search=…
//
// The words are passed on to the source, and a source that can search its own
// records does (eDOS, AIMS and Sales Pulse 365 list at most 200 at a time, so
// they look through everything that is waiting before cutting the list). The
// same rule is then applied here to whatever came back, so every source is
// searched the same way whether or not it knows the parameter:
//
//   every word typed must be found somewhere in the item as the source sent
//   it: its reference, who or what it is for, the amount, who raised it, its
//   notes and tags. Upper and lower case are the same.
//
// The wording of an item's buttons ("Approve ₹7,662") is not part of it, or
// "approve" would find everything.
const MAX_SEARCH = 80;
const SKIP = new Set(['actions']);

/** What was typed, tidied: one space between words, at most 80 characters. '' = no search. */
const searchText = (value) => {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_SEARCH);
};

const wordsOf = (search) => searchText(search).toLowerCase().split(' ').filter(Boolean);

// Every plain value in the item, however it is nested (a few levels is all a card has)
const collect = (value, out, depth) => {
  if (value === null || value === undefined || depth > 4) return;
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'number') out.push(String(value));
  else if (Array.isArray(value)) value.forEach((v) => collect(v, out, depth + 1));
  else if (typeof value === 'object') {
    Object.keys(value).forEach((key) => {
      if (!SKIP.has(key)) collect(value[key], out, depth + 1);
    });
  }
};

const matches = (item, words) => {
  const out = [];
  collect(item, out, 0);
  const text = out.join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
};

/**
 * The source's answer with only the items that match. `pending` (the true
 * totals) is left as it is; each stage's `count` becomes how many matched.
 */
const found = (data, search) => {
  const words = wordsOf(search);
  if (!data || !Array.isArray(data.stages) || !words.length) return data;
  // A source that searched for itself says so, and its count may be more than it listed
  const searched = typeof data.search === 'string' && data.search !== '';
  const stages = data.stages.map((stage) => {
    const items = (stage.items || []).filter((item) => matches(item, words));
    const count = searched ? Math.max(Number(stage.count) || 0, items.length) : items.length;
    // a stage's total value is of the whole stage, not of what matched
    const { value_text: _value, ...rest } = stage;
    return { ...rest, count, items };
  });
  return { ...data, stages, search: searchText(search) };
};

module.exports = { searchText, found, matches, wordsOf };
