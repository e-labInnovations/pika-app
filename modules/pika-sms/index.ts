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

type Native = {
  configure(config: SmsConfig): void;
  getStatus(): SmsStatus;
  syncNow(): void;
  scanInbox(sinceMs?: number | null): number;
  requestBatteryExemption(): boolean;
  openNotificationAccess(): boolean;
  setUpiAppsEnabled(enabled: boolean): void;
  setDigestEnabled?(enabled: boolean): void;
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
};
