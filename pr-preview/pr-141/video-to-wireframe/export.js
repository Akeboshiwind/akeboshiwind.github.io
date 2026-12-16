export const QUALITY = 0.9;

export function fill(template, data, renderer) {
  return template.replace(/%%(DATA|RENDERER)%%/g, (_, name) => (name === "DATA" ? data : renderer));
}

const pick = (from, keys) => Object.fromEntries(keys.filter((k) => k in from).map((k) => [k, from[k]]));

export function surface(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  return Object.assign(document.createElement("canvas"), { width: w, height: h });
}

function cut(bitmap, n, src) {
  const [x, y, w, h] = src;
  if (x < 0 || y < 0 || x + w > bitmap.width || y + h > bitmap.height) {
    throw new RangeError(`crop ${JSON.stringify(src)} is outside frame ${n} (${bitmap.width}×${bitmap.height})`);
  }
  const canvas = surface(w, h);
  canvas.getContext("2d").drawImage(bitmap, x, y, w, h, 0, 0, w, h);
  return canvas;
}

async function jpeg(canvas, quality) {
  const blob = canvas.convertToBlob
    ? await canvas.convertToBlob({ type: "image/jpeg", quality })
    : await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("the canvas encoded nothing"))), "image/jpeg", quality));
  if (blob.type !== "image/jpeg") throw new Error(`the browser encoded ${blob.type}, not image/jpeg`);
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * The export of `project` as one HTML page, its crops cut from `frames`, a frame source as frames.js opens.
 *
 * Each frame is asked for once, and its bitmap is only borrowed: every crop from it is drawn before the next
 * `await`. Resolves to the page, how many images it inlines and its size in bytes as UTF-8.
 */
export async function buildExport(project, frames, { renderer, template, quality = QUALITY, onProgress = () => {} }) {
  if (renderer.toLowerCase().includes("</script")) throw new Error("the renderer cannot be inlined: it contains </script");
  const crops = [];
  const index = new Map();
  const inline = (c) => {
    const key = [c.frame, ...c.src].join(",");
    if (!index.has(key)) {
      index.set(key, crops.length);
      crops.push(c);
    }
    return { image: index.get(key), at: c.at, size: c.src.slice(2), ...pick(c, ["id", "inherit"]) };
  };
  const screens = project.screens.map((s) => ({
    id: s.id,
    name: s.name,
    ...pick(s, ["parent", "variant", "hide"]),
    layers: s.layers.map(inline),
    hotspots: s.hotspots,
  }));

  const byFrame = new Map();
  crops.forEach((c, i) => byFrame.set(c.frame, [...(byFrame.get(c.frame) ?? []), i]));
  const images = new Array(crops.length);
  let done = 0;
  for (const [n, list] of byFrame) {
    const bitmap = await frames.frame(n);
    const canvases = list.map((i) => cut(bitmap, n, crops[i].src));
    for (const [k, i] of list.entries()) {
      images[i] = await jpeg(canvases[k], quality);
      onProgress(++done, crops.length);
    }
  }

  const wireframe = {
    start: screens.length ? screens[0].id : null,
    size: project.video.size,
    screens,
    variants: project.variants ?? [],
    variantSwitch: project.variantSwitch ?? null,
    images,
  };
  const html = fill(template, JSON.stringify(wireframe).replaceAll("<", "\\u003c"), renderer);
  return { html, images: images.length, bytes: new Blob([html]).size };
}

const WEB_PAGE = { type: "text/html", description: "Web page", extension: ".html" };

/**
 * Save `text` as a file named `name`, of `kind` (a web page unless given): through the save dialog where the
 * browser has `showSaveFilePicker`, otherwise, or where the dialog fails, as a download. Resolves to "picker",
 * "cancelled" or "download".
 */
export async function save(text, name = "wireframe.html", { type, description, extension } = WEB_PAGE) {
  const blob = new Blob([text], { type });
  if (typeof showSaveFilePicker === "function") {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description, accept: { [type]: [extension] } }] });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return "picker";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  // Revoked later, not at once: Safari may not have started reading the blob when click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "download";
}
