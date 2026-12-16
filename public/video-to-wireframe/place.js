// Where a crop added to a screen lands. The screen view shows the screen from origin, its frame point at the view's
// top left, at scale k, scrolled down scrollTop px of the view. The frame and the screen share an x axis.
export function placeCrop([x], { scrollTop, k, origin: [, oy] }) {
  return [x, Math.max(0, Math.round(oy + scrollTop / k))];
}
