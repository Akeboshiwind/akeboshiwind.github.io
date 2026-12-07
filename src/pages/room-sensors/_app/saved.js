/** The plans the user has saved to come back to, each with a picture of how it looked. */
import { readPlan } from './plan.js';

const entry = (v) => {
  if (typeof v !== 'object' || v === null) return [];
  const { id, plan, thumbnail } = v;
  const read = readPlan(plan);
  return read && typeof id === 'string' && typeof thumbnail === 'string' && thumbnail.startsWith('data:image/') ? [{ id, plan: read, thumbnail }] : [];
};

/** The saved plans stored as `value`, in the order they were saved, leaving out any that are malformed or whose plan no longer reads. */
export const parseSaved = (value) => (Array.isArray(value) ? value.flatMap(entry) : []);
