import { useEffect, useState } from 'react';

/* Searching one software's approvals (the search box on its list).

   The words are sent to the hub (GET …/pending?search=words), which has the
   software look through everything it has waiting: an item far down a long
   list is found though it was never loaded on this phone. What comes back is
   kept in the store as `store.found`:

     { swId, search, loaded, fetching, error,
       stages: { [key]: { count, items } } }

   and only while the search box on that software's list has something in it. */

/** What was typed, tidied the way the server tidies it */
export const tidy = text =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

/** The answer to this search of this software, or null while it is not in yet */
export const foundFor = (store, sw, search) => {
  const found = store.found;
  return found && search && found.swId === sw.id && found.search === search
    ? found
    : null;
};

const NONE = { count: 0, items: [] };
export const foundStage = (found, st) =>
  (found && found.stages && found.stages[st.key]) || NONE;

/** The matches of one stage, without what was decided a moment ago (`gone`) */
export const foundItems = (found, sw, st, gone) =>
  foundStage(found, st).items.filter(
    item =>
      !(gone || []).some(
        g => g.id === item.id && g.swId === sw.id && g.stage === st.key,
      ),
  );

/** How many match in one stage: the server's count, less what was just decided */
export const foundCount = (found, sw, st, gone) => {
  const stage = foundStage(found, st);
  const hidden = stage.items.length - foundItems(found, sw, st, gone).length;
  return Math.max((stage.count || 0) - hidden, 0);
};

/** How many match in the whole software */
export const foundTotal = (found, sw, gone) =>
  sw.stages.reduce((n, st) => n + foundCount(found, sw, st, gone), 0);

/** `value`, a moment after it stops changing; emptied at once (clearing the
    box should not wait) */
export function useSettled(value, ms = 350) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), value ? ms : 0);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return value ? settled : value;
}
