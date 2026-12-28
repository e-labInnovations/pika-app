/** Pure rules for server push registration (no React Native imports, so node tests can load it). */

/** Re-register at most this often when nothing changed, so the server's lastSeenAt stays fresh. */
export const REGISTER_EVERY_MS = 24 * 60 * 60 * 1000;

export type RegistrationState = { pushToken: string | null; registeredAt: number };

/** POST /api/push/register is needed: never registered, a new FCM token, or the last one is a day old. */
export function needsRegistration(state: RegistrationState | null, pushToken: string, now: number): boolean {
  if (!state || !state.pushToken || state.pushToken !== pushToken) return true;
  return now - state.registeredAt >= REGISTER_EVERY_MS || now < state.registeredAt;
}

/**
 * Keeps a registration from outliving a sign-out. `run` starts one registration (concurrent
 * calls share it); the registration checks `current()` after each await and must not store
 * anything once it is false. `invalidate` (sign-out) makes every registration already started
 * stale, then waits for the one in flight to finish (at most `timeoutMs`), so a POST it
 * already sent reaches the server before the sign-out's DELETE.
 */
export function createRegistrationGate<T>(fallback: T) {
  let generation = 0;
  let inFlight: { gen: number; promise: Promise<T> } | null = null;
  return {
    run(fn: (current: () => boolean) => Promise<T>): Promise<T> {
      if (inFlight && inFlight.gen === generation) return inFlight.promise;
      const gen = generation;
      const entry: { gen: number; promise: Promise<T> } = { gen, promise: Promise.resolve(fallback) };
      entry.promise = fn(() => gen === generation)
        .catch(() => fallback)
        .finally(() => {
          if (inFlight === entry) inFlight = null;
        });
      inFlight = entry;
      return entry.promise;
    },
    async invalidate(timeoutMs: number): Promise<void> {
      generation++;
      const pending = inFlight?.promise;
      if (!pending) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        pending.then(
          () => undefined,
          () => undefined,
        ),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      clearTimeout(timer);
    },
  };
}
