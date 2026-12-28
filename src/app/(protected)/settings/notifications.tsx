import * as Notifications from "expo-notifications";
import { router, useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, ScrollView, Switch, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import { showAlert } from "@/components/ui/AlertDialog";
import { useAuth } from "@/context/AuthContext";
import { formatRelativeShort } from "@/lib/format-date";
import { getPushStatus, registerPush } from "@/lib/push";
import {
  usePushPrefs,
  useUpdatePushPrefs,
  type PushPrefKey,
  type PushPrefs,
} from "@/services/gql/user-settings/push-notifications.service";
import { useColors } from "@/theme/colors";

const KINDS: { key: PushPrefKey; icon: string; title: string; description: string }[] = [
  {
    key: "digest",
    icon: "message-square-text",
    title: "Evening review (9 pm)",
    description: "Bank SMS still waiting for review, with Add all for the ones that are ready. Only when there are some.",
  },
  {
    key: "bills",
    icon: "calendar-clock",
    title: "Bills due tomorrow",
    description: "Reminders and recurring charges due the next day, at 9 am.",
  },
  {
    key: "balance",
    icon: "scale",
    title: "Balance mismatch",
    description: "When an account in Pika stops matching the bank's balance after a change made elsewhere.",
  },
  {
    key: "weekly",
    icon: "chart-column",
    title: "Weekly summary",
    description: "Sunday 8 pm: what you spent, by category, against the week before.",
  },
  {
    key: "transactions",
    icon: "arrow-left-right",
    title: "Added elsewhere",
    description: "Transactions added on the web, through MCP, Telegram or the admin. Ones added on this phone aren't sent.",
  },
];

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between px-4 py-3">
      <Text className="text-[14px] text-on-surface">{label}</Text>
      <Text className="text-[14px] text-on-surface-variant">{value}</Text>
    </View>
  );
}

export default function NotificationsSettingsScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);
  const { user } = useAuth();
  const { id, prefs, unsupported } = usePushPrefs(user?.id);
  const { updatePushPrefs } = useUpdatePushPrefs();
  const [local, setLocal] = useState<PushPrefs | null>(null);
  const shown = local ?? prefs;

  const [status, setStatus] = useState(getPushStatus());
  const [permission, setPermission] = useState<Notifications.PermissionStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    setStatus(getPushStatus());
    Notifications.getPermissionsAsync()
      .then((p) => setPermission(p.status))
      .catch(() => {});
  }, []);
  useFocusEffect(reload);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && reload());
    return () => sub.remove();
  }, [reload]);

  const toggle = async (key: PushPrefKey, on: boolean) => {
    if (!id || !shown) return;
    const next = { ...shown, [key]: on };
    setLocal(next);
    try {
      await updatePushPrefs(id, next);
    } catch (err: any) {
      showAlert({ title: "Could not save", message: err?.message ?? "Something went wrong." });
    } finally {
      setLocal(null);
    }
  };

  const registerAgain = async () => {
    setBusy(true);
    try {
      const ok = await registerPush(true);
      if (!ok) {
        showAlert({
          title: "Couldn't register this phone",
          message: "Check the connection and try again. The server needs Firebase set up to send notifications.",
        });
      }
    } finally {
      setBusy(false);
      reload();
    }
  };

  const available = !!status?.available;
  const registered = !!status?.pushToken;
  const denied = permission === "denied";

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
          <Text className="flex-1 text-[20px] font-black tracking-[-0.5px] text-on-surface">Notifications</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, gap: 14 }}>
        {!available ? (
          <View className="rounded-2xl bg-surface-mid p-4">
            <Text className="text-[14px] text-on-surface-variant leading-[19px]">
              {Platform.OS === "android"
                ? "This build of Pika can't receive notifications from your server yet. Update the app to get them."
                : "Notifications from your Pika server work in the Android app only."}
            </Text>
          </View>
        ) : (
          <View className="rounded-2xl bg-surface-mid overflow-hidden">
            <Row label="This phone" value={registered ? "Registered" : "Not registered"} />
            <Row
              label="Last notification"
              value={status?.lastPushAt ? formatRelativeShort(new Date(status.lastPushAt)) : "None yet"}
            />
            {denied && (
              <TouchableOpacity
                onPress={() => Linking.openSettings()}
                activeOpacity={0.75}
                className="flex-row items-center gap-3 px-4 py-3"
              >
                <DynamicIcon name="bell-off" size={18} color={C.primary} />
                <View className="flex-1">
                  <Text className="text-[14px] font-semibold text-on-surface">Notifications are off for Pika</Text>
                  <Text className="text-[12px] text-on-surface-variant leading-[17px]">
                    Allow them in Android settings → Apps → Pika → Notifications.
                  </Text>
                </View>
                <DynamicIcon name="chevron-right" size={16} color={C.outlineVariant} />
              </TouchableOpacity>
            )}
            {!registered && (
              <TouchableOpacity
                onPress={registerAgain}
                disabled={busy}
                activeOpacity={0.75}
                className="flex-row items-center gap-3 px-4 py-3"
              >
                <DynamicIcon name="refresh-cw" size={18} color={C.primary} />
                <Text className="flex-1 text-[14px] font-semibold text-on-surface">
                  {busy ? "Registering…" : "Register this phone"}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {unsupported ? (
          <View className="rounded-2xl bg-surface-mid p-4">
            <Text className="text-[14px] text-on-surface-variant leading-[19px]">
              Your Pika server doesn&apos;t send notifications yet.
            </Text>
          </View>
        ) : (
          <View className="rounded-2xl bg-surface-mid overflow-hidden">
            {KINDS.map((k, i) => (
              <View
                key={k.key}
                className="flex-row items-center gap-3 p-4"
                style={i > 0 ? { borderTopWidth: 1, borderTopColor: `${C.outlineVariant}33` } : undefined}
              >
                <DynamicIcon name={k.icon} size={18} color={C.primary} />
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-on-surface">{k.title}</Text>
                  <Text className="text-[12px] text-on-surface-variant leading-[17px]">{k.description}</Text>
                </View>
                <Switch
                  value={shown ? shown[k.key] : true}
                  disabled={!shown}
                  onValueChange={(v) => toggle(k.key, v)}
                />
              </View>
            ))}
          </View>
        )}

        <Text className="text-[12px] text-on-surface-variant leading-[17px] px-1">
          These come from your Pika server, so they arrive even when Pika isn&apos;t open. They apply to every phone
          you&apos;re signed in on. Bank SMS cards still come straight from this phone. Announcements from the admin
          are always on; mute their &quot;Announcements&quot; channel in Android settings if you don&apos;t want them.
        </Text>
      </ScrollView>
    </View>
  );
}
