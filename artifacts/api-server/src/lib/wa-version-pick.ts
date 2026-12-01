// Which WhatsApp Web version to announce. Pure, so it can be tested.
//
// 2026-12-01: every account was refused with 405 for hours. The GitHub file
// still listed a version WhatsApp had retired, the lookup trusted it first and
// «confirmed» it again after every refusal. WhatsApp's own page is asked first
// now, and a version WhatsApp refused is passed over whoever offers it.

export type WaVersion = [number, number, number];
export const REJECTED_FOR_MS = 12 * 60 * 60 * 1000;

const rejected = new Map<string, number>();

export function rejectVersion(v: WaVersion, now = Date.now()) { rejected.set(v.join("."), now); }
export function acceptVersion(v: WaVersion) { rejected.delete(v.join(".")); }
export function isRejectedVersion(v: WaVersion, now = Date.now()): boolean {
  const at = rejected.get(v.join("."));
  return at !== undefined && now - at < REJECTED_FOR_MS;
}

/** The first candidate WhatsApp has not refused; when it refused them all, the newest. */
export function pickVersion(candidates: WaVersion[], now = Date.now()): WaVersion | null {
  return candidates.find((v) => !isRejectedVersion(v, now))
    ?? [...candidates].sort((a, b) => b[2] - a[2])[0] ?? null;
}
