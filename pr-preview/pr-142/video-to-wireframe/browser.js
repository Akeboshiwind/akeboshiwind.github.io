import { newProject } from "./project.js";
import { start } from "./history.js";
import { fingerprint } from "./videoid.js";
import { localStore, revKey } from "./store.js";
import { buildExport, save } from "./export.js";

const text = async (name) => {
  const res = await fetch(new URL(name, import.meta.url));
  if (!res.ok) throw new Error(`can't read ${name}: ${res.status} ${res.statusText}`);
  return res.text();
};

const stem = (name) => name.replace(/\.[^.]*$/, "") || name;

export function browserExporter(frames, name) {
  return {
    async export(project) {
      const [renderer, template] = await Promise.all([text("./render.js"), text("./page.template.html")]);
      const { html, images } = await buildExport(project, frames, { renderer, template });
      const file = `${stem(name)}.wireframe.html`;
      const how = await save(html, file);
      return how === "cancelled" ? "export cancelled" : `exported ${file}, ${images} images`;
    },
  };
}

/** A file that neither WebCodecs nor a <video> element can read here. */
export class Unreadable extends Error {
  name = "Unreadable";
}

async function openSource(file) {
  // frames.js loads mp4box.js from a CDN, so the start page loads it only once a video is picked.
  const { openFrames, FramesUnsupported } = await import("./frames.js");
  let decoded;
  try {
    return await openFrames(file);
  } catch (e) {
    if (!(e instanceof FramesUnsupported)) throw e;
    decoded = e;
  }
  const { openVideoFrames } = await import("./videoframes.js");
  try {
    return await openVideoFrames(file);
  } catch (played) {
    if (!(played instanceof FramesUnsupported)) throw played;
    throw new Unreadable(`${file.name} can't be opened in this browser: it isn't a video this page can read. `
      + "Pick an MP4 or MOV, or a video this browser plays, such as a WebM in Chrome. "
      + `(Decoding it: ${decoded.message}. Playing it: ${played.message}.)`);
  }
}

/**
 * The workspace for the video `file`, its kept project loaded, or a new one from the video's frame count, rate and
 * size. With `expect`, a fingerprint, refuses any other video, so a project is never re-opened on the wrong one.
 */
export async function openBrowser(file, { ls, expect = null, expectName = "", onCompact, onConflict = () => {} }) {
  const id = await fingerprint(file);
  if (expect !== null && id !== expect) {
    throw new Error(`${file.name} isn't the video ${expectName} was made from: pick that video, or a copy of it`);
  }
  const frames = await openSource(file);
  const store = localStore(ls, { fingerprint: id, name: file.name }, { onCompact });
  let kept;
  try {
    kept = store.load();
  } catch (e) {
    frames.close();
    throw e;
  }
  addEventListener("storage", (e) => {
    if (e.key === revKey(id) && store.stale()) onConflict();
  });
  return {
    name: store.name,
    key: id,
    frames,
    store,
    exporter: browserExporter(frames, store.name),
    history: kept ?? start(newProject({ count: frames.count, fps: frames.fps, size: frames.size })),
    fresh: kept === null,
  };
}
