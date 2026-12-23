/**
 * The 32-bit FNV-1a hash of `text`'s UTF-16 code units, as eight hex digits. It catches damage and
 * tells two texts apart; it is no secret and keeps nobody out who sets out to change a file.
 */
export function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
