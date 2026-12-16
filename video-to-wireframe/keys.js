// A record holding no key but those named: one it doesn't know, misspelt or from another tool, is refused by name
// rather than dropped on the next save.
export function only(v, keys, what) {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error(`${what}: not a record: ${JSON.stringify(v)}`);
  const unknown = Object.keys(v).filter((k) => !keys.includes(k));
  if (unknown.length) throw new Error(`${what}: unknown ${unknown.length === 1 ? "key" : "keys"} ${unknown.map((k) => JSON.stringify(k)).join(", ")}`);
  return v;
}
