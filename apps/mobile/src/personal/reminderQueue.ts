/**
 * One serial queue for all reminder scheduling work (the planner, Settings
 * and Erase), so two reschedules never overlap.  The epoch is bumped by
 * Erase; a plan started before it must not write its picks back afterwards.
 * No native imports, so it is usable from the provider and tests.
 */

let chain: Promise<unknown> = Promise.resolve();
let epoch = 0;

/** Run `fn` after every earlier queued job has finished (whether or not it failed). */
export function enqueueReminderWork<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

export function reminderEpoch(): number {
  return epoch;
}

/** Invalidate plans in flight (Erase). */
export function bumpReminderEpoch(): void {
  epoch += 1;
}
