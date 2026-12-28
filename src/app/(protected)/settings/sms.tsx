import { router, useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import { showAlert } from "@/components/ui/AlertDialog";
import { formatRelativeShort } from "@/lib/format-date";
import {
  disableSmsCapture,
  enableSmsCapture,
  getSmsStatus,
  openNotificationAccess,
  requestBatteryExemption,
  rescanSms,
  setDigestEnabled,
  setUpiAppsEnabled,
  smsCaptureAvailable,
} from "@/lib/sms-capture";
import { getPushStatus } from "@/lib/push";
import { usePendingSms } from "@/services/gql/sms/sms.service";
import { useAuth } from "@/context/AuthContext";
import { useGetUserSettings, useUpdateUserSettings } from "@/services/gql/user-settings/user-settings.service";
import { UserSettingUpdate_smsReplyAction_MutationInput as ReplyAction } from "@/services/gql/types/graphql";
import { useColors } from "@/theme/colors";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between px-4 py-3">
      <Text className="text-[14px] text-on-surface">{label}</Text>
      <Text className="text-[14px] text-on-surface-variant">{value}</Text>
    </View>
  );
}

export default function SmsSettingsScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);
  const [status, setStatus] = useState(getSmsStatus());
  const [serverDigest, setServerDigest] = useState(!!getPushStatus()?.serverDigest);
  const [busy, setBusy] = useState(false);
  const { total } = usePendingSms(1);
  const { user } = useAuth();
  const { data: settings } = useGetUserSettings(user?.id);
  const { updateUserSettings } = useUpdateUserSettings();
  const [maxAmount, setMaxAmount] = useState<string | null>(null);
  const shownMax = maxAmount ?? String(settings?.smsAutoConfirmMaxAmount ?? 2000);

  const saveSetting = async (data: { smsAutoConfirm?: boolean; smsAutoConfirmMaxAmount?: number; smsReplyAction?: ReplyAction }) => {
    if (!settings) return;
    try {
      await updateUserSettings({ id: settings.id, data });
    } catch (err: any) {
      showAlert({ title: "Could not save", message: err?.message ?? "Something went wrong." });
    }
  };

  const reload = useCallback(() => {
    setStatus(getSmsStatus());
    setServerDigest(!!getPushStatus()?.serverDigest);
  }, []);
  useFocusEffect(reload);
  // Back from the battery dialog or Android settings: show the new state.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && reload());
    return () => sub.remove();
  }, [reload]);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const res = await enableSmsCapture();
        if (!res.ok) {
          showAlert({
            title: "SMS capture is off",
            message: res.reason,
            buttons: [
              { text: "Open settings", onPress: () => Linking.openSettings() },
              { text: "OK", style: "cancel" },
            ],
          });
        }
      } else {
        await disableSmsCapture();
      }
    } finally {
      setBusy(false);
      reload();
    }
  };

  const allowBackground = () => {
    if (requestBatteryExemption()) {
      reload();
      return;
    }
    showAlert({
      title: "Keep Pika running",
      message:
        "Choose Allow in the dialog. On Xiaomi, Oppo, Vivo, Realme or OnePlus also turn on Autostart for Pika and set " +
        "Battery to \"No restrictions\" in Android settings → Apps → Pika, or the phone still stops it in the background.",
      buttons: [
        { text: "App settings", onPress: () => Linking.openSettings() },
        { text: "OK", style: "cancel" },
      ],
    });
  };

  const askNotificationAccess = () => {
    if (openNotificationAccess()) {
      reload();
      return;
    }
    showAlert({
      title: "Allow notification access",
      message:
        "Turn Pika on in the list that opens. If Android says it's a restricted setting, open Android settings → " +
        "Apps → Pika → ⋮ (top right) → Allow restricted settings, then come back and try again.",
      buttons: [
        { text: "App settings", onPress: () => Linking.openSettings() },
        { text: "OK", style: "cancel" },
      ],
    });
  };

  const toggleUpiApps = (on: boolean) => {
    setUpiAppsEnabled(on);
    reload();
    if (on && !status?.notificationAccess) askNotificationAccess();
  };

  const toggleDigest = (on: boolean) => {
    setDigestEnabled(on);
    reload();
  };

  const rescan = () => {
    const added = rescanSms(7);
    reload();
    showAlert({
      title: "Checked the last 7 days",
      message: added
        ? `${added} SMS queued. Ones already in Pika are skipped.`
        : "No new bank SMS found.",
    });
  };

  return (
    <View className="flex-1 bg-surface">
      <View style={{ paddingTop: topPad }} className="px-5 pb-3 bg-surface">
        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            onPress={() => router.back()}
            activeOpacity={0.7}
            className="w-9 h-9 rounded-full items-center justify-center bg-surface-mid"
          >
            <DynamicIcon name="chevron-left" size={20} color={C.onSurface} />
          </TouchableOpacity>
          <Text className="flex-1 text-[20px] font-black tracking-[-0.5px] text-on-surface">Bank SMS</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, gap: 14 }}>
        {!smsCaptureAvailable ? (
          <View className="rounded-2xl bg-surface-mid p-4">
            <Text className="text-[14px] text-on-surface-variant">
              SMS capture works in the Android app only.
            </Text>
          </View>
        ) : (
          <>
            <View className="rounded-2xl bg-surface-mid p-4 gap-2">
              <View className="flex-row items-center gap-3">
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-on-surface">Capture bank SMS</Text>
                  <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                    Debit, credit and card SMS from your bank and Pluxee become transactions to confirm.
                    The SMS text is sent to your Pika server; nothing changes until you confirm.
                  </Text>
                </View>
                <Switch value={!!status?.enabled} disabled={busy} onValueChange={toggle} />
              </View>
            </View>

            {status?.enabled && (
              <View className="rounded-2xl bg-surface-mid overflow-hidden">
                <Row label="Receive SMS permission" value={status.canReceive ? "Allowed" : "Not allowed"} />
                <Row label="Read inbox permission" value={status.canRead ? "Allowed" : "Not allowed"} />
                <Row label="Signed in" value={status.hasToken ? "Yes" : "No"} />
                <Row
                  label="Background battery"
                  value={status.batteryUnrestricted ? "Unrestricted" : "Optimized (may block SMS)"}
                />
                <Row label="Waiting to upload" value={String(status.queued)} />
                <Row
                  label="Last caught in background"
                  value={status.lastReceivedAt ? formatRelativeShort(new Date(status.lastReceivedAt)) : "Never"}
                />
                <Row
                  label="Last uploaded"
                  value={status.lastUploadAt ? formatRelativeShort(new Date(status.lastUploadAt)) : "Never"}
                />
                <Row
                  label="Last server wake-up"
                  value={status.lastServerWakeAt ? formatRelativeShort(new Date(status.lastServerWakeAt)) : "Never"}
                />
                <Row
                  label="Inbox last checked"
                  value={status.lastInboxScan ? formatRelativeShort(new Date(status.lastInboxScan)) : "Never"}
                />
                <Row label="Senders" value={status.senders.join(", ") || "—"} />
              </View>
            )}

            {status?.enabled && (
              <View className="gap-2">
                <TouchableOpacity
                  onPress={() => router.push("/sms")}
                  activeOpacity={0.75}
                  className="flex-row items-center gap-3 rounded-2xl bg-surface-mid p-4"
                >
                  <DynamicIcon name="message-square-text" size={18} color={C.primary} />
                  <Text className="flex-1 text-[14px] font-semibold text-on-surface">Review pending SMS</Text>
                  <Text className="text-[14px] text-on-surface-variant">{total}</Text>
                  <DynamicIcon name="chevron-right" size={16} color={C.outlineVariant} />
                </TouchableOpacity>
                {!status.batteryUnrestricted && (
                  <TouchableOpacity
                    onPress={allowBackground}
                    activeOpacity={0.75}
                    className="flex-row items-center gap-3 rounded-2xl bg-surface-mid p-4"
                  >
                    <DynamicIcon name="battery-warning" size={18} color={C.primary} />
                    <View className="flex-1">
                      <Text className="text-[14px] font-semibold text-on-surface">Allow running in background</Text>
                      <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                        Needed for a notification the moment a bank SMS arrives.
                      </Text>
                    </View>
                    <DynamicIcon name="chevron-right" size={16} color={C.outlineVariant} />
                  </TouchableOpacity>
                )}
                {!status.notificationAccess && (
                  <TouchableOpacity
                    onPress={askNotificationAccess}
                    activeOpacity={0.75}
                    className="flex-row items-center gap-3 rounded-2xl bg-surface-mid p-4"
                  >
                    <DynamicIcon name="bell-ring" size={18} color={C.primary} />
                    <View className="flex-1">
                      <Text className="text-[14px] font-semibold text-on-surface">Allow notification access</Text>
                      <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                        Catches bank SMS even after Pika is swiped away from recent apps. Only the arrival of a
                        message is noticed; Pika then reads bank SMS from the inbox as usual.
                      </Text>
                    </View>
                    <DynamicIcon name="chevron-right" size={16} color={C.outlineVariant} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={rescan}
                  activeOpacity={0.75}
                  className="flex-row items-center gap-3 rounded-2xl bg-surface-mid p-4"
                >
                  <DynamicIcon name="refresh-cw" size={18} color={C.primary} />
                  <Text className="flex-1 text-[14px] font-semibold text-on-surface">Check last 7 days again</Text>
                </TouchableOpacity>
              </View>
            )}

            {status?.enabled && (
              <View className="rounded-2xl bg-surface-mid overflow-hidden">
                <View className="flex-row items-center gap-3 p-4">
                  <View className="flex-1">
                    <Text className="text-[15px] font-semibold text-on-surface">
                      UPI app payments (Google Pay, PhonePe)
                    </Text>
                    <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                      Money received over UPI often comes with no bank SMS. Pika reads Google Pay and PhonePe
                      notifications on this phone and sends only the &quot;money received&quot; ones to your Pika
                      server. Other notifications never leave the phone.
                    </Text>
                  </View>
                  <Switch value={!!status.upiAppsEnabled} onValueChange={toggleUpiApps} />
                </View>
                {status.upiAppsEnabled && (
                  <>
                    <Row label="Notification access" value={status.notificationAccess ? "Allowed" : "Not allowed"} />
                    <Row
                      label="Last payment caught"
                      value={status.lastUpiAt ? formatRelativeShort(new Date(status.lastUpiAt)) : "Never"}
                    />
                    {!status.notificationAccess && (
                      <TouchableOpacity
                        onPress={askNotificationAccess}
                        activeOpacity={0.75}
                        className="flex-row items-center gap-3 px-4 py-3"
                      >
                        <DynamicIcon name="bell-ring" size={18} color={C.primary} />
                        <View className="flex-1">
                          <Text className="text-[14px] font-semibold text-on-surface">Allow notification access</Text>
                          <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                            Needed to see Google Pay and PhonePe payments.
                          </Text>
                        </View>
                        <DynamicIcon name="chevron-right" size={16} color={C.outlineVariant} />
                      </TouchableOpacity>
                    )}
                    <Text className="text-[12px] text-on-surface-variant leading-[17px] px-4 pb-4">
                      Add gpay or phonepe to the SMS identifiers of the account these payments land in
                      (Settings → Accounts → edit).
                    </Text>
                  </>
                )}
              </View>
            )}

            {status?.enabled && status.digestEnabled !== undefined && (
              <View className="rounded-2xl bg-surface-mid p-4">
                <View className="flex-row items-center gap-3">
                  <View className="flex-1">
                    <Text className="text-[15px] font-semibold text-on-surface">Evening reminder (9 pm)</Text>
                    <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                      One notification listing the bank SMS still waiting for review, with Add all for the ones
                      that are ready. Nothing is sent when there are none.
                    </Text>
                  </View>
                  <Switch value={status.digestEnabled} onValueChange={toggleDigest} />
                </View>
                {serverDigest && (
                  <TouchableOpacity onPress={() => router.push("/settings/notifications")} activeOpacity={0.75}>
                    <Text className="text-[12px] text-on-surface-variant leading-[17px] mt-2">
                      Your Pika server sends this reminder now, so this phone doesn&apos;t. Turn it on or off in
                      Settings → Notifications.
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {status?.enabled && settings && (
              <View className="rounded-2xl bg-surface-mid p-4 gap-3">
                <View className="flex-row items-center gap-3">
                  <View className="flex-1">
                    <Text className="text-[15px] font-semibold text-on-surface">Auto-add trusted merchants</Text>
                    <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                      When a merchant was confirmed the same way the last 3 times, new SMS from it are added
                      without review. They show on Home with Undo. Transfers and refunds always wait.
                    </Text>
                  </View>
                  <Switch
                    value={!!settings.smsAutoConfirm}
                    onValueChange={(v) => saveSetting({ smsAutoConfirm: v })}
                  />
                </View>
                {settings.smsAutoConfirm && (
                  <View className="flex-row items-center gap-3">
                    <Text className="flex-1 text-[14px] text-on-surface">Only up to</Text>
                    <TextInput
                      value={shownMax}
                      onChangeText={setMaxAmount}
                      onEndEditing={() => {
                        const n = parseFloat(shownMax);
                        if (Number.isFinite(n) && n >= 0) saveSetting({ smsAutoConfirmMaxAmount: n });
                        setMaxAmount(null);
                      }}
                      keyboardType="decimal-pad"
                      className="min-w-[90px] rounded-xl bg-surface px-3 py-2 text-right text-[14px] text-on-surface"
                    />
                  </View>
                )}
              </View>
            )}

            {status?.enabled && settings && (
              <View className="rounded-2xl bg-surface-mid p-4 gap-3">
                <View>
                  <Text className="text-[15px] font-semibold text-on-surface">Replying to a notification</Text>
                  <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                    Type what it was in the notification (e.g. &quot;lunch with @Rony, split&quot;). The AI reads it with
                    the SMS; the bank&apos;s amount and time are kept.
                  </Text>
                </View>
                <View className="flex-row gap-2">
                  {[
                    { value: ReplyAction.add, label: "Add it" },
                    { value: ReplyAction.review, label: "Show me first" },
                  ].map((o) => {
                    const on = (settings.smsReplyAction ?? "add") === o.value;
                    return (
                      <TouchableOpacity
                        key={o.value}
                        onPress={() => saveSetting({ smsReplyAction: o.value })}
                        activeOpacity={0.75}
                        className="flex-1 items-center rounded-xl py-2.5"
                        style={{ backgroundColor: on ? C.primaryBright : C.surface }}
                      >
                        <Text className="text-[13px] font-semibold" style={{ color: on ? "#fff" : C.onSurface }}>
                          {o.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <Text className="text-[12px] text-on-surface-variant leading-[17px] px-1">
              Each SMS is matched to an account by its SMS identifiers (Settings → Accounts → edit), e.g. X7497 for a
              bank account or xx7618, pluxee-meal for a meal card.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}
