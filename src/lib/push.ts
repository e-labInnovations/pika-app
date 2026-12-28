import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { PikaSms } from "../../modules/pika-sms";
import { API_URL, CLIENT_HEADERS } from "./constants";
import { createRegistrationGate, needsRegistration } from "./push-decide";
import { storage } from "./storage";
import { tokenManager } from "./token-manager";
import { versionLabel } from "./updates";

/**
 * Server push (FCM, see modules/pika-sms PikaPush.kt). The native side receives and draws
 * the notifications on its own; this registers the phone's FCM token with the server for
 * the signed-in user (POST /api/push/register) and removes it on sign-out. Firebase
 * re-issuing the token while the app is closed is handled natively (PushRegisterWorker).
 */

const TIMEOUT_MS = 10_000;

/** The build can receive server pushes (Android with Firebase config). */
export function pushAvailable(): boolean {
  return Platform.OS === "android" && !!PikaSms.getPushStatus()?.available;
}

export function getPushStatus() {
  return PikaSms.getPushStatus();
}

async function send(
  method: "POST" | "DELETE",
  authToken: string,
  body: object,
  timeoutMs = TIMEOUT_MS,
  path = "/api/push/register",
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `JWT ${authToken}`,
        ...CLIENT_HEADERS,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Android 13+: ask once; a "no" is respected (Settings → Notifications explains how to allow it). */
async function askPermissionOnce(): Promise<void> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === "undetermined") await Notifications.requestPermissionsAsync();
  } catch {}
}

// A sign-out makes a registration still in flight stale (see createRegistrationGate).
const gate = createRegistrationGate(false);
/** The FCM token of the last POST sent, so a sign-out during that POST can still remove it. */
let lastPosted: string | null = null;

/**
 * Registers this phone for the signed-in user: on sign-in, app start and return to the
 * foreground. Skips the network when the same token was registered in the last day
 * (`force` ignores that). True when the server has this phone's token.
 */
export function registerPush(force = false): Promise<boolean> {
  return gate.run((current) => doRegister(force, current));
}

async function doRegister(force: boolean, current: () => boolean): Promise<boolean> {
  const status = PikaSms.getPushStatus();
  if (Platform.OS !== "android" || !status?.available) return false;
  await askPermissionOnce();
  const pushToken = await PikaSms.getPushToken();
  if (!pushToken) return false;
  if (!force && !needsRegistration(status, pushToken, Date.now())) return true;
  const authToken = await tokenManager.getValidToken();
  if (!authToken || !current()) return false;
  lastPosted = pushToken;
  // A server without push yet answers 404: nothing stored, tried again next start.
  const res = await send("POST", authToken, { token: pushToken, appVersion: versionLabel() });
  // Signed out meanwhile: don't store the old session; the sign-out's DELETE removes it.
  if (!res.ok || !current()) return false;
  PikaSms.setPushRegistration({ apiUrl: API_URL, token: authToken, pushToken });
  return true;
}

/**
 * A Pika notification was tapped (its link carried the push-log id, see
 * src/app/+native-intent.tsx): POST /api/push/opened, which records the first open on the
 * server. Best effort, never throws; signed out, it does nothing.
 */
export async function reportPushOpened(logId: string): Promise<void> {
  try {
    const authToken = await tokenManager.getValidToken();
    if (!authToken) return;
    await send("POST", authToken, { logId }, TIMEOUT_MS, "/api/push/opened");
  } catch {}
}

/**
 * On sign-out, while the session is still valid on the server (before the logout
 * mutation): stop any registration in flight, forget the registration on the phone (pushes
 * that still arrive are dropped) and ask the server to remove the token, waiting for the
 * answer (bounded). `authToken` is the session token when it was already cleared from
 * storage (401 path); it may be invalid by then, so that DELETE is best effort.
 */
export async function unregisterPush(authToken?: string | null): Promise<void> {
  await gate.invalidate(3_000);
  const pushToken = PikaSms.getPushStatus()?.pushToken ?? lastPosted;
  lastPosted = null;
  PikaSms.clearPushRegistration();
  if (!pushToken) return;
  const token = authToken ?? (await storage.getToken());
  if (!token) return;
  await send("DELETE", token, { token: pushToken }, 5_000).catch(() => {});
}
