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

/**
 * Query parameter on a push notification's tap target carrying the server's push-log id
 * (PikaPush.OPEN_PARAM in Kotlin; keep both in step).
 */
export const OPEN_PARAM = "pikaPush";
const LOG_ID = /^[0-9A-Fa-f-]{36}$/;

/**
 * Splits a tapped push's push-log id off an incoming link: "pika://sms?pikaPush=<id>" →
 * { path: "pika://sms", logId: "<id>" }. Other query parameters and a hash stay; a link
 * without the parameter (or with a malformed id) comes back with logId null.
 */
export function splitOpenTag(path: string): { path: string; logId: string | null } {
  const q = path.indexOf("?");
  if (q < 0) return { path, logId: null };
  const hashAt = path.indexOf("#", q);
  const query = path.slice(q + 1, hashAt < 0 ? undefined : hashAt);
  const hash = hashAt < 0 ? "" : path.slice(hashAt);
  let logId: string | null = null;
  let found = false;
  const kept = query.split("&").filter((part) => {
    const eq = part.indexOf("=");
    const key = eq < 0 ? part : part.slice(0, eq);
    if (key !== OPEN_PARAM) return part.length > 0;
    found = true;
    const value = eq < 0 ? "" : part.slice(eq + 1);
    if (LOG_ID.test(value)) logId = value;
    return false;
  });
  if (!found) return { path, logId: null };
  return { path: path.slice(0, q) + (kept.length ? `?${kept.join("&")}` : "") + hash, logId };
}
