import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React from "react";
import {
  Image,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import {
  SettingSectionItem,
  type SettingSection,
} from "@/components/settings/SettingSectionItem";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuth } from "@/context/AuthContext";
import { useColors } from "@/theme/colors";
import { smsCaptureAvailable } from "@/lib/sms-capture";
import { selfUpdateEnabled, versionLabel } from "@/lib/updates";
import { checkForUpdatesNow } from "@/components/updates/UpdateGate";

const SECTIONS: SettingSection[] = [
  {
    id: "categories",
    title: "Categories",
    icon: "folder",
    description: "Manage all your categories",
    color: "#10b981",
    onPress: () => router.push("/settings/categories"),
  },
  {
    id: "tags",
    title: "Tags",
    icon: "tag",
    description: "Manage all your tags",
    color: "#3b82f6",
    onPress: () => router.push("/settings/tags"),
  },
  {
    id: "accounts",
    title: "Accounts",
    icon: "wallet",
    description: "Manage your bank accounts and wallets",
    color: "#f59e0b",
    onPress: () => router.push("/settings/accounts"),
  },
  {
    id: "general",
    title: "General",
    icon: "settings",
    description: "App preferences and behavior",
    color: "#6b7280",
    onPress: () => router.push("/settings/general"),
  },
  {
    id: "ai",
    title: "AI",
    icon: "sparkles",
    description: "Gemini key and MCP API keys",
    color: "#8b5cf6",
    onPress: () => router.push("/settings/ai"),
  },
  {
    id: "budgets",
    title: "Budgets",
    icon: "target",
    description: "Monthly limits per category",
    color: "#f97316",
    onPress: () => router.push("/settings/budgets"),
  },
  {
    id: "statement",
    title: "Import statement",
    icon: "file-text",
    description: "Add what a bank statement PDF has and Pika doesn't",
    color: "#0ea5e9",
    onPress: () => router.push("/settings/statement"),
  },
  ...(Platform.OS === "android"
    ? [
        {
          id: "notifications",
          title: "Notifications",
          icon: "bell",
          description: "Reminders and summaries from your Pika server",
          color: "#4d8eff",
          onPress: () => router.push("/settings/notifications"),
        },
      ]
    : []),
  ...(smsCaptureAvailable
    ? [
        {
          id: "sms",
          title: "Bank SMS",
          icon: "message-square-text",
          description: "Turn bank SMS into transactions",
          color: "#ef4444",
          onPress: () => router.push("/settings/sms"),
        },
      ]
    : []),
  {
    id: "cleanup",
    title: "Clean up",
    icon: "brush-cleaning",
    description: "Duplicates and categories to merge",
    color: "#14b8a6",
    onPress: () => router.push("/settings/cleanup"),
  },
];

function chunk<T>(arr: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
    arr.slice(i * size, i * size + size),
  );
}

export default function SettingsScreen() {
  const C = useColors();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);

  const rows = chunk(SECTIONS, 2);

  return (
    <View className="flex-1 bg-surface">
      <StatusBar style="auto" />

      {/* Header */}
      <View style={{ paddingTop: topPad }} className="px-5 pb-3 bg-surface">
        <Text className="text-[22px] font-black tracking-[-0.5px] text-on-surface mb-0.5">
          Settings
        </Text>
        <Text className="text-[12px] text-on-surface-variant">
          Manage your app preferences
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: 40,
          gap: 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile card */}
        {user && (
          <TouchableOpacity
            onPress={() => router.push("/settings/profile")}
            activeOpacity={0.75}
            className="flex-row items-center gap-4 p-4 rounded-2xl bg-surface-mid"
          >
            <UserAvatar
              id={user.id}
              name={user.name ?? user.email}
              avatarUrl={user.avatar?.url}
              size={52}
            />
            <View className="flex-1 min-w-0">
              <Text
                className="text-[16px] font-bold text-on-surface"
                numberOfLines={1}
              >
                {user.name ?? "—"}
              </Text>
              <Text
                className="text-[12px] text-on-surface-variant mt-0.5"
                numberOfLines={1}
              >
                {user.email}
              </Text>
            </View>
            <DynamicIcon
              name="chevron-right"
              size={18}
              color={C.outlineVariant}
            />
          </TouchableOpacity>
        )}

        {/* Sections grid */}
        <View className="gap-3">
          {rows.map((row, rowIdx) => (
            <View key={rowIdx} className="flex-row gap-3">
              {row.map((section) => (
                <SettingSectionItem key={section.id} section={section} />
              ))}
              {row.length === 1 && <View className="flex-1" />}
            </View>
          ))}
        </View>

        {/* App info */}
        <View className="p-5 rounded-2xl bg-surface-low items-center gap-2">
          <Image
            source={require("../../../../../assets/icons/ios-light.png")}
            className="w-16 h-16 rounded-2xl"
          />
          <Text className="text-[16px] font-bold text-on-surface">Pika</Text>
          <Text className="text-[12px] text-on-surface-variant">
            Version {versionLabel()}
          </Text>
          {selfUpdateEnabled && (
            <TouchableOpacity
              onPress={checkForUpdatesNow}
              activeOpacity={0.8}
              className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5 mt-1"
              style={{ backgroundColor: `${C.primary}22` }}
            >
              <DynamicIcon name="refresh-cw" size={13} color={C.primary} />
              <Text className="text-[12px] font-semibold" style={{ color: C.primary }}>
                Check for updates
              </Text>
            </TouchableOpacity>
          )}
          <Text className="text-[11px] text-on-surface-variant text-center opacity-60 leading-relaxed">
            {"AI-Powered Personal Finance\n& Expense Tracking"}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
