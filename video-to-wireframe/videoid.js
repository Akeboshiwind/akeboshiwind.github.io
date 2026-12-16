export const HEAD = 2 * 1024 * 1024;
export const TAIL = 1024 * 1024;

/**
 * Names a video by its bytes, not its file name, so a renamed copy has the same fingerprint: SHA-256 of its first
 * 2 MB and its last 1 MB, then its size. An MP4's head is mostly its index, which two videos from the same encoder
 * can share, and its tail is picture data, which tells them apart.
 */
export async function fingerprint(file) {
  const bytes = await new Blob([file.slice(0, HEAD), file.slice(Math.max(0, file.size - TAIL))]).arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hash}-${file.size}`;
}
