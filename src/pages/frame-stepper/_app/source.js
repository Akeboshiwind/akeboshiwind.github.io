// The shared frame modules are plain ES modules under public/, which Vite won't bundle, so they're loaded at runtime.
// A full URL: Vite's dev server rewrites a path to `?import`, which it refuses for a file in public/.
export async function openSource(file) {
  const url = new URL(`${import.meta.env.BASE_URL}lib/video-frames/open.js`, location.href).href;
  const { openSource: open } = await import(/* @vite-ignore */ url);
  return open(file);
}
