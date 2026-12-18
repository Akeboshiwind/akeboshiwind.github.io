export const MAX_ZOOM = 4;
export const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, MAX_ZOOM];

// zoom: the one picked, or null to fit; fits: the scale that fits the view's width. The normal view never draws a
// screen larger than the recording; the expanded view is for drawing exactly, so it fits whatever that takes.
export const viewScale = ({ zoom, fits, expanded }) => zoom ?? (expanded ? fits : Math.min(1, fits));

export function zoomStep(k, dir) {
  return dir > 0 ? ZOOMS.find((z) => z > k) ?? MAX_ZOOM : ZOOMS.findLast((z) => z < k) ?? ZOOMS[0];
}
