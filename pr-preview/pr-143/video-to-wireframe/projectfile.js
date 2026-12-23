// The project file: the bare project, without the undo log, which is only valid
// against the base it was recorded from.

import { parseProject } from "./project.js";
import { save } from "./export.js";

const DAY = 86_400_000;
// Safari deletes what a site keeps in the browser after 7 days of use without a visit, so a file is asked for well
// before.
export const NUDGE_AFTER = 3 * DAY;

export const fileText = (project) => JSON.stringify(parseProject(project), null, 1);

export const saveProjectFile = (project, name) =>
  save(fileText(project), name, { type: "application/json", description: "Project file", extension: ".json" });

export async function readProjectFile(file) {
  try {
    return parseProject(JSON.parse(await file.text()));
  } catch (e) {
    throw new Error(`${file.name} isn't a project file: ${e.message}`);
  }
}

/** Refuses a project made from a video of another frame count or size than `frames`'s. */
export function checkFits(project, { count, size: [w, h] }, name) {
  const { count: c, size: [pw, ph] } = project.video;
  if (c !== count || pw !== w || ph !== h) {
    throw new Error(`${name} was made from a video of ${c} frames at ${pw}×${ph}, not this one's ${count} at ${w}×${h}`);
  }
}

/** Whether to ask for a file save: there is work in the project, and no file saved in the last NUDGE_AFTER. */
export function wantsFile(history, filedAt, now) {
  const { base } = history;
  const work = history.log.length > 0 || base.screens.length > 0 || base.annotations.length > 0 || base.variants.length > 0;
  return work && (filedAt === null || now - filedAt > NUDGE_AFTER);
}
