/** The plans the user has saved to come back to, each with a name and a picture of how it looked. */
import { readPlan } from './plan.js';

/** The first of "Room 1", "Room 2", … not among `names`. */
export const nextName = (names) => {
  let n = 1;
  while (names.includes(`Room ${n}`)) n++;
  return `Room ${n}`;
};

const nameOf = (name) => (typeof name === 'string' && name.trim() ? name : null);

const entry = (v) => {
  if (typeof v !== 'object' || v === null) return [];
  const { id, name, plan, thumbnail } = v;
  const read = readPlan(plan);
  return read && typeof id === 'string' && typeof thumbnail === 'string' && thumbnail.startsWith('data:image/')
    ? [{ id, name: nameOf(name), plan: read, thumbnail }]
    : [];
};

/**
 * The saved plans stored as `value`, in the order they were saved, leaving out any that are malformed or whose plan no longer reads.
 * One stored without a name takes the next name unused by the rest.
 */
export const parseSaved = (value) => {
  const entries = Array.isArray(value) ? value.flatMap(entry) : [];
  const taken = entries.flatMap(({ name }) => (name ? [name] : []));
  return entries.map((saved) => {
    if (saved.name) return saved;
    const name = nextName(taken);
    taken.push(name);
    return { ...saved, name };
  });
};
