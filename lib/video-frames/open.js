// Frame access to a picked video: exact, through frames.js, where WebCodecs can decode it; else through a <video>
// element, through videoframes.js. Shared by the tools that step through a video's frames.

/** A file that neither WebCodecs nor a <video> element can read here. */
export class Unreadable extends Error {
  name = "Unreadable";
}

export async function openSource(file) {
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
