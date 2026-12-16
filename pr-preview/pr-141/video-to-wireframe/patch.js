// A structural diff between JSON values, as ops that apply either way. An op is one of
//   { p, a?, b? }          the object at path p had key p.at(-1) as a, and has it as b; a missing side is a missing key
//   { p, i, a: [], b: [] } the array at path p had the run a at index i, and has the run b there instead
// forward applies the b sides, inverse the a sides. Applying an op first checks the side it replaces, so ops
// made for another value throw rather than corrupt this one.

const isArray = Array.isArray;
const isObject = (v) => v !== null && typeof v === "object" && !isArray(v);
const sameKind = (x, y) => (isArray(x) && isArray(y)) || (isObject(x) && isObject(y));
const has = (o, k) => Object.hasOwn(o, k);

export function equal(x, y) {
  if (x === y) return true;
  if (!sameKind(x, y)) return false;
  if (isArray(x)) return x.length === y.length && x.every((v, i) => equal(v, y[i]));
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => has(y, k) && equal(x[k], y[k]));
}

/** The ops that take x to y, two objects or two arrays. */
export function diff(x, y, path = [], out = []) {
  if (isArray(x)) diffArray(x, y, path, out);
  else diffObject(x, y, path, out);
  return out;
}

function diffObject(x, y, path, out) {
  for (const k of Object.keys(x)) {
    if (!has(y, k)) out.push({ p: [...path, k], a: x[k] });
    else if (sameKind(x[k], y[k])) diff(x[k], y[k], [...path, k], out);
    else if (!equal(x[k], y[k])) out.push({ p: [...path, k], a: x[k], b: y[k] });
  }
  for (const k of Object.keys(y)) if (!has(x, k)) out.push({ p: [...path, k], b: y[k] });
}

// A hunk is a run between elements the arrays share (their LCS), so two edits far apart in one array stay two
// small ops. The ops apply in order, each at its index in y, which is its index in the array the earlier ones left.
function diffArray(x, y, path, out) {
  let pre = 0;
  while (pre < x.length && pre < y.length && equal(x[pre], y[pre])) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && equal(x[x.length - 1 - suf], y[y.length - 1 - suf])) suf++;
  const a = x.slice(pre, x.length - suf), b = y.slice(pre, y.length - suf);
  if (a.length === 0 && b.length === 0) return;
  // Past this many cells the LCS table costs more than the op it would shrink.
  const hunks = a.length * b.length > 40_000 ? [[0, a.length, 0, b.length]] : lcsHunks(a, b);
  for (const [i0, i1, j0, j1] of hunks) {
    const ha = a.slice(i0, i1), hb = b.slice(j0, j1);
    const at = pre + j0;
    if (ha.length === hb.length && ha.every((v, k) => sameKind(v, hb[k]))) ha.forEach((v, k) => diff(v, hb[k], [...path, at + k], out));
    else out.push({ p: path, i: at, a: ha, b: hb });
  }
}

// [i0, i1, j0, j1] for each run a[i0..i1) against b[j0..j1) between shared elements, in order.
function lcsHunks(a, b) {
  const n = a.length, m = b.length, w = m + 1;
  const len = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i * w + j] = equal(a[i], b[j]) ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
  }
  const hunks = [];
  let i = 0, j = 0, i0 = 0, j0 = 0;
  const close = () => { if (i > i0 || j > j0) hunks.push([i0, i, j0, j]); };
  while (i < n && j < m) {
    if (equal(a[i], b[j])) {
      close();
      i0 = ++i;
      j0 = ++j;
    } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  i = n;
  j = m;
  close();
  return hunks;
}

function update(v, path, f) {
  if (path.length === 0) return f(v);
  const [k, ...rest] = path;
  if (isArray(v) && Number.isInteger(k) && k >= 0 && k < v.length) return v.with(k, update(v[k], rest, f));
  if (isObject(v) && has(v, k)) return { ...v, [k]: update(v[k], rest, f) };
  throw new Error(`patch does not fit: no ${JSON.stringify(k)} here`);
}

const fits = (ok, op) => {
  if (!ok) throw new Error(`patch does not fit: ${JSON.stringify(op).slice(0, 200)}`);
};

function applyOp(value, op, from, to) {
  if ("i" in op) {
    const was = op[from];
    return update(value, op.p, (array) => {
      fits(isArray(array) && op.i + was.length <= array.length && equal(array.slice(op.i, op.i + was.length), was), op);
      return array.toSpliced(op.i, was.length, ...op[to]);
    });
  }
  const key = op.p.at(-1);
  return update(value, op.p.slice(0, -1), (object) => {
    fits(isObject(object) && (from in op ? has(object, key) && equal(object[key], op[from]) : !has(object, key)), op);
    if (to in op) return { ...object, [key]: op[to] };
    const { [key]: _, ...rest } = object;
    return rest;
  });
}

export const forward = (value, ops) => ops.reduce((v, op) => applyOp(v, op, "a", "b"), value);
export const inverse = (value, ops) => ops.reduceRight((v, op) => applyOp(v, op, "b", "a"), value);
