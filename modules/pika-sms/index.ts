import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

export type SmsConfig = {
  enabled: boolean;
  apiUrl: string | null;
  token: string | null;
  senders: string[];
};

export type SmsStatus = {
  enabled: boolean;
  hasToken: boolean;
  senders: string[];
  queued: number;
  lastInboxScan: number;
  /** When the receiver last caught a bank SMS on its own; 0 = never. */
  lastReceivedAt: number;
  /** When the server last accepted an upload; 0 = never. */
  lastUploadAt: number;
  /**
   * When the server's silent wake-up push (no bank SMS uploaded for a day) last ran the
   * inbox catch-up; 0 = never. Missing on builds from before it.
   */
  lastServerWakeAt?: number;
  /** Pika is left out of battery optimization, so the receiver isn't stopped. */
  batteryUnrestricted: boolean;
  canReceive: boolean;
  canRead: boolean;
  /** Forwarding of Google Pay / PhonePe "money received" notifications is switched on. */
  upiAppsEnabled: boolean;
  /** Pika has notification access, so its UPI app listener can run. */
  notificationAccess: boolean;
  /** When a UPI app notification was last forwarded; 0 = never. */
  lastUpiAt: number;
  /** The 9 pm notification of SMS still waiting for review is on (older builds: missing). */
  digestEnabled?: boolean;
};

export type PushStatus = {
  /** The build has Firebase config (google-services.json), so it can get a push token. */
  available: boolean;
  /** The FCM token the server accepted for the signed-in user; null = not registered. */
  pushToken: string | null;
  /** When the token was last registered with the server; 0 = never. */
  registeredAt: number;
  /** When a server push last arrived; 0 = never. */
  lastPushAt: number;
  /** The server sends the 9 pm digest now, so the phone's own one stands down. */
  serverDigest: boolean;
};

export type PushRegistration = { apiUrl: string; token: string; pushToken: string };

type Native = {
  configure(config: SmsConfig): void;
  getStatus(): SmsStatus;
  syncNow(): void;
  scanInbox(sinceMs?: number | null): number;
  requestBatteryExemption(): boolean;
  openNotificationAccess(): boolean;
  setUpiAppsEnabled(enabled: boolean): void;
  setDigestEnabled?(enabled: boolean): void;
  // Missing on builds from before server push (an OTA can reach them).
  getPushToken?(): Promise<string | null>;
  setPushRegistration?(config: PushRegistration): void;
  clearPushRegistration?(): void;
  getPushStatus?(): PushStatus;
};

/** Android-only native module; null on iOS/web and in Expo Go. */
const native = Platform.OS === "android" ? requireOptionalNativeModule<Native>("PikaSms") : null;

export const PikaSms = {
  isAvailable: native != null,
  configure: (config: SmsConfig) => native?.configure(config),
  getStatus: (): SmsStatus | null => native?.getStatus() ?? null,
  syncNow: () => native?.syncNow(),
  scanInbox: (sinceMs?: number | null): number => native?.scanInbox(sinceMs ?? null) ?? 0,
  /** Opens Android's "stop optimizing battery usage?" dialog; true if already exempt. */
  requestBatteryExemption: (): boolean => native?.requestBatteryExemption() ?? false,
  /** Opens Android's notification access screen; true if Pika already has access. */
  openNotificationAccess: (): boolean => native?.openNotificationAccess() ?? false,
  setUpiAppsEnabled: (enabled: boolean) => native?.setUpiAppsEnabled(enabled),
  setDigestEnabled: (enabled: boolean) => native?.setDigestEnabled?.(enabled),
  /** This phone's FCM token; null without Firebase config, Play services, or on older builds. */
  getPushToken: async (): Promise<string | null> => (native?.getPushToken ? native.getPushToken() : null),
  setPushRegistration: (config: PushRegistration) => native?.setPushRegistration?.(config),
  clearPushRegistration: () => native?.clearPushRegistration?.(),
  getPushStatus: (): PushStatus | null => native?.getPushStatus?.() ?? null,
};
