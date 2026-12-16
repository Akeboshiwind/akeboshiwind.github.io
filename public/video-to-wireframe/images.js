import { surface } from "./export.js";

async function encode(frames, n) {
  const bitmap = await frames.frame(n);
  const canvas = surface(bitmap.width, bitmap.height);
  // The bitmap is borrowed: drawn before the next await.
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  const blob = canvas.convertToBlob
    ? await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })
    : await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error(`frame ${n} encoded to nothing`))), "image/jpeg", 0.92));
  return URL.createObjectURL(blob);
}

/**
 * `url(n)` is frame n's URL, or null while it is made, when `onReady(n)` follows, or once making it failed, which
 * `onError` hears once; `get(n)` resolves to it.
 */
export function frameImages(frames, { onReady = () => {}, onError = () => {} } = {}) {
  const urls = new Map();
  const making = new Map();
  const failed = new Set();
  function get(n) {
    if (urls.has(n)) return Promise.resolve(urls.get(n));
    if (!making.has(n)) {
      making.set(n, encode(frames, n).then((url) => {
        urls.set(n, url);
        making.delete(n);
        onReady(n);
        return url;
      }, (e) => {
        making.delete(n);
        throw e;
      }));
    }
    return making.get(n);
  }
  return {
    get,
    url(n) {
      if (urls.has(n)) return urls.get(n);
      if (!making.has(n) && !failed.has(n)) get(n).catch((e) => { failed.add(n); onError(e); });
      return null;
    },
  };
}
