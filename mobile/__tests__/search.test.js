/**
 * The search on a software's list: what the server found, read for the screen.
 *
 * @format
 */

import { findItem } from '../src/store/selectors';
import {
  foundCount,
  foundFor,
  foundItems,
  foundStage,
  foundTotal,
  tidy,
} from '../src/utils/search';

const SW = {
  id: 'edos',
  stages: [{ key: 'req' }, { key: 'other' }],
};
const FOUND = {
  swId: 'edos',
  search: 'chandigarh',
  loaded: true,
  stages: {
    // the server counted 3 matches and listed 2 of them
    req: {
      count: 3,
      items: [{ id: 45, party: 'Chandigarh Panel' }, { id: 46 }],
    },
  },
};
const STORE = {
  live: {
    edos: { loaded: true, stages: { req: { count: 50, items: [{ id: 1 }] } } },
  },
  found: FOUND,
};

test('what is typed is tidied the way the server tidies it', () => {
  expect(tidy('  Ravi   TEJA ')).toBe('Ravi TEJA');
  expect(tidy(null)).toBe('');
  expect(tidy('x'.repeat(200))).toHaveLength(80);
});

test('an answer belongs to one software and one search', () => {
  expect(foundFor(STORE, SW, 'chandigarh')).toBe(FOUND);
  expect(foundFor(STORE, SW, 'chandi')).toBeNull();
  expect(foundFor(STORE, { id: 'ats', stages: [] }, 'chandigarh')).toBeNull();
  expect(foundFor(STORE, SW, '')).toBeNull();
  expect(foundFor({ found: null }, SW, 'chandigarh')).toBeNull();
});

test('counts and items are read per stage, and a stage with no match is empty', () => {
  expect(foundStage(FOUND, { key: 'req' }).items).toHaveLength(2);
  expect(foundStage(FOUND, { key: 'other' })).toEqual({ count: 0, items: [] });
  expect(foundCount(FOUND, SW, { key: 'req' }, [])).toBe(3);
  expect(foundTotal(FOUND, SW, [])).toBe(3);
  expect(foundTotal(null, SW, [])).toBe(0);
});

test('what was decided a moment ago leaves the results at once', () => {
  const gone = [{ swId: 'edos', stage: 'req', id: 45, at: 1 }];
  expect(foundItems(FOUND, SW, { key: 'req' }, gone).map(i => i.id)).toEqual([
    46,
  ]);
  expect(foundCount(FOUND, SW, { key: 'req' }, gone)).toBe(2);
  // another software's decision does not touch it
  const other = [{ swId: 'ats', stage: 'req', id: 45, at: 1 }];
  expect(foundItems(FOUND, SW, { key: 'req' }, other)).toHaveLength(2);
});

test('an item is found by id in the list, or among the results', () => {
  expect(findItem(STORE, SW, { key: 'req' }, 1)).toEqual({ id: 1 });
  // never in the list: only the search has it
  expect(findItem(STORE, SW, { key: 'req' }, 45).party).toBe(
    'Chandigarh Panel',
  );
  expect(findItem(STORE, SW, { key: 'req' }, 99)).toBeNull();
  expect(
    findItem({ ...STORE, found: null }, SW, { key: 'req' }, 45),
  ).toBeNull();
});
