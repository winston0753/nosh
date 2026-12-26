/** A whole number from a dish ID and a salt: the same on every phone and in every version. */
export function hash(id: number, salt = ''): number {
  let h = 2166136261;
  for (const c of `${salt}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}
