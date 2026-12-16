// The projects this browser keeps, in localStorage, one key per video named by its fingerprint and an index of them.
// Each holds the undo history as history.js keeps it, so undo survives a reload. The prefix's version changes
// whenever a kept value's shape does.

import { parseProject } from "./project.js";
import { restore, compact } from "./history.js";

const PREFIX = "video-to-wireframe.v1.";
export const INDEX = `${PREFIX}index`;
export const projectKey = (fingerprint) => `${PREFIX}project.${fingerprint}`;
export const revKey = (fingerprint) => `${PREFIX}rev.${fingerprint}`;
export const filedKey = (fingerprint) => `${PREFIX}filed.${fingerprint}`;
export const collapsedKey = (key) => `wireframe.collapsed ${key}`;

export class Conflict extends Error {
  name = "Conflict";
}

/** A kept record that doesn't restore, with its text, so it can be saved somewhere before it is replaced. */
export class Unrestorable extends Error {
  name = "Unrestorable";
  constructor(message, { fingerprint, name, text }) {
    super(message);
    Object.assign(this, { fingerprint, projectName: name, text });
  }
}

/**
 * localStorage, or null where the browser refuses it, as a private window or blocked cookies may, where even
 * reading the property throws.
 */
export function storage(get = () => globalThis.localStorage) {
  try {
    const ls = get();
    ls.getItem(INDEX);
    return ls;
  } catch {
    return null;
  }
}

/** The projects kept, `{fingerprint, name, updatedAt}`, the most recently saved first. */
export function projects(ls) {
  return [...JSON.parse(ls.getItem(INDEX) ?? "[]")].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Removes everything this browser keeps for the video `fingerprint`'s project. */
export function forget(ls, fingerprint) {
  ls.setItem(INDEX, JSON.stringify(projects(ls).filter((p) => p.fingerprint !== fingerprint)));
  for (const key of [projectKey(fingerprint), revKey(fingerprint), filedKey(fingerprint), collapsedKey(fingerprint)]) ls.removeItem(key);
}

// The origin's localStorage, about 5 M characters in Chromium and WebKit, is shared by every project and the rest of
// the site, so one project's record is kept under this.
export const BUDGET = 1_500_000;

// Chromium and WebKit throw a DOMException named QuotaExceededError; Firefox's is NS_ERROR_DOM_QUOTA_REACHED.
const isQuota = (e) => e?.name === "QuotaExceededError" || e?.name === "NS_ERROR_DOM_QUOTA_REACHED";

function shrink(h) {
  const folded = compact(h, { keep: Math.floor(h.log.length / 2) });
  if (folded !== h) return folded;
  return h.cursor < h.log.length ? { ...h, log: h.log.slice(0, h.cursor) } : null;
}

/**
 * The project kept for the video `fingerprint`, under the name of the file it was started from, `name` for a new one.
 *
 * A save that would be over `budget`, or that the browser refuses as full, folds the oldest edits into the base until
 * it fits, telling `onCompact(lost)` how many edits undo can no longer reach, and resolves to the history it kept.
 * Where even the base alone doesn't fit, it rejects, and the record kept before is left as it was.
 *
 * Tabs on one project: the first to save wins. A save rejects with a Conflict once another tab has saved since this
 * store last loaded or saved, until `load()` takes that version or `keepMine()` lets the next save overwrite it.
 */
export function localStore(ls, { fingerprint, name: picked }, { now = Date.now, budget = BUDGET, onCompact = () => {} } = {}) {
  const key = projectKey(fingerprint);
  const revOf = () => Number(ls?.getItem(revKey(fingerprint)) ?? 0);
  let rev = revOf();
  // From the index, not the record, which may not parse.
  const name = (ls === null ? null : projects(ls).find((p) => p.fingerprint === fingerprint)?.name) ?? picked;
  return {
    name,
    /** Whether another tab has saved the project since this store last loaded or saved it. */
    stale: () => revOf() !== rev,
    keepMine() {
      rev = revOf();
    },
    /** When a project file was last saved from this project, or null. */
    filedAt() {
      const at = ls?.getItem(filedKey(fingerprint));
      return at == null ? null : Number(at);
    },
    filed(at = now()) {
      try {
        ls?.setItem(filedKey(fingerprint), String(at));
      } catch (e) {
        if (!isQuota(e)) throw e;
      }
    },
    /** The kept history, or null for a video with no project kept; throws Unrestorable where the record won't restore. */
    load() {
      if (ls === null) return null;
      const kept = ls.getItem(key);
      if (kept === null) return null;
      rev = revOf();
      try {
        const { base, log, cursor } = JSON.parse(kept);
        return restore({ base: parseProject(base), log, cursor });
      } catch (e) {
        throw new Unrestorable(`The project kept for ${name} can't be read: ${e.message}`, { fingerprint, name, text: kept });
      }
    },
    async save(history) {
      if (ls === null) throw new Error("this browser keeps nothing for this page, as in a private window");
      if (revOf() !== rev) throw new Conflict("another tab saved this project since this one loaded it");
      const updatedAt = now();
      const full = "this browser's storage for this page is full: not saved, and the copy saved before is kept";
      const index = JSON.stringify([{ fingerprint, name, updatedAt }, ...projects(ls).filter((p) => p.fingerprint !== fingerprint)]);
      const before = ls.getItem(key);
      const next = String(rev + 1);
      let h = history;
      for (;;) {
        const { base, log, cursor } = h;
        const text = JSON.stringify({ fingerprint, name, updatedAt, base, log, cursor });
        const over = text.length > budget;
        if (!over) {
          try {
            ls.setItem(key, text);
            ls.setItem(revKey(fingerprint), next);
            ls.setItem(INDEX, index);
            break;
          } catch (e) {
            if (!isQuota(e)) throw e;
          }
        }
        const smaller = shrink(h);
        if (smaller === null) {
          // The record may have been written before the index was refused; the index still describes the one before.
          if (before === null) ls.removeItem(key);
          else ls.setItem(key, before);
          if (rev === 0) ls.removeItem(revKey(fingerprint));
          else ls.setItem(revKey(fingerprint), String(rev));
          throw new Error(over ? `this project is over the ${budget} characters a project may keep here: not saved` : full);
        }
        h = smaller;
      }
      rev += 1;
      const lost = history.log.length - h.log.length;
      if (lost > 0) onCompact(lost);
      return h;
    },
  };
}
