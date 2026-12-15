// Tracks "do not interrupt" work (booking form open, payment in progress) so that a
// consent withdrawal in another tab can stop measurement at once WITHOUT reloading this
// tab out from under a customer who is paying. Deferred actions run the moment the last
// critical section ends.

let active = 0;
const whenIdle = new Set<() => void>();

/** Marks a critical section; call the returned function (idempotent) when it ends. */
export function beginCritical(): () => void {
  active++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    active = Math.max(0, active - 1);
    if (active === 0) {
      const fns = [...whenIdle];
      whenIdle.clear();
      fns.forEach((fn) => fn());
    }
  };
}

export const isCriticalActive = (): boolean => active > 0;

/** Runs fn now if nothing critical is running, otherwise as soon as it all ends. */
export function runWhenIdle(fn: () => void): void {
  if (active === 0) fn();
  else whenIdle.add(fn);
}

export function __resetActivityForTests(): void {
  active = 0;
  whenIdle.clear();
}
