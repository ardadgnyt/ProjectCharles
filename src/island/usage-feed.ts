// v1.2.3: every quota reading of the page, whoever asked for it (the island's gauges, the usage
// panels, a notice), so what shows a quota number anywhere can follow the newest one.
export type UsageReading = { value: any; at: number };
type Listener = (provider: string, value: any) => void;

const last = new Map<string, UsageReading>();
const listeners = new Set<Listener>();

/** A reading that says something about now: not a failure and not a repeated old value. */
export const usableUsage = (v: any) => !!v && !v.unavailable && !v.stale && !!(v.fiveHour || v.weekly);

export function publishUsage(provider: string, value: any, now = Date.now()) {
  if (!usableUsage(value)) return;
  const at = Number(value.updatedAt) > 1e11 ? Math.min(now, Number(value.updatedAt)) : now;
  if (at < (last.get(provider)?.at || 0)) return;
  last.set(provider, { value, at });
  for (const fn of listeners) fn(provider, value);
}
export const lastUsage = (provider: string) => last.get(provider);
export function onUsage(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The same window's reset time moves a little between readings (Codex counts it from "now").
const RESET_DRIFT_S = 3600;
export const sameReset = (a: number | null | undefined, b: number | null | undefined) =>
  a && b ? Math.abs(a - b) < RESET_DRIFT_S : !a && !b;

export type WindowNow = { renewed: boolean; remaining: number; resetsAt: number | null };
/** What a window that was once written down looks like now; `value`: a reading, or null for the clock alone. */
export function windowNow(
  was: { window: string; remaining: number; resetsAt: number | null },
  value: any,
  now = Date.now(),
): WindowNow {
  const same = { renewed: false, remaining: was.remaining, resetsAt: was.resetsAt };
  const renewed = { ...same, renewed: true };
  if (was.resetsAt && was.resetsAt * 1000 <= now) return renewed;
  if (!usableUsage(value)) return same;
  const w = value[was.window];
  if (typeof w?.remaining !== 'number') return same;
  // No reset time (GitHub Copilot at times): an allowance that jumps up was renewed.
  if (!was.resetsAt && !w.resetsAt && w.remaining - was.remaining >= 25) return renewed;
  if (was.resetsAt && (w.idle || (w.resetsAt && w.resetsAt - was.resetsAt >= RESET_DRIFT_S))) return renewed;
  return { renewed: false, remaining: w.remaining, resetsAt: w.resetsAt ?? was.resetsAt };
}
