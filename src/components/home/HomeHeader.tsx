import { router } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../Icon";
import { UserAvatar } from "../UserAvatar";
import { useAuth } from "../../context/AuthContext";
import { firstName, greetingFor } from "../../lib/home";
import { useColors } from "../../theme/colors";

type Props = { topPad: number };

/** Compact Home header: avatar (→ profile), greeting + first name, Search and Notifications. */
export function HomeHeader({ topPad }: Props) {
  const C = useColors();
  const { user } = useAuth();
  const name = firstName(user?.name, user?.email);

  return (
    <View className="flex-row items-center gap-3 px-4 pb-2 bg-surface" style={{ paddingTop: topPad + 4 }}>
      <TouchableOpacity
        onPress={() => router.push("/settings/profile")}
        activeOpacity={0.8}
        accessibilityLabel="Open profile"
        hitSlop={4}
      >
        <UserAvatar id={user?.id ?? ""} name={user?.name ?? user?.email ?? "?"} avatarUrl={user?.avatar?.url} size={40} />
      </TouchableOpacity>
      <View className="flex-1 min-w-0">
        <Text className="text-[12px] text-on-surface-variant">{greetingFor(new Date().getHours())}</Text>
        <Text className="text-[17px] font-bold text-on-surface" numberOfLines={1}>
          {name}
        </Text>
      </View>
      <TouchableOpacity
        className="w-11 h-11 rounded-full items-center justify-center bg-surface-mid"
        activeOpacity={0.75}
        onPress={() => router.push({ pathname: "/transactions", params: { focusSearch: "1" } })}
        accessibilityLabel="Search transactions"
      >
        <DynamicIcon name="search" size={20} color={C.onSurface} strokeWidth={2} />
      </TouchableOpacity>
      <TouchableOpacity
        className="w-11 h-11 rounded-full items-center justify-center bg-surface-mid"
        activeOpacity={0.75}
        onPress={() => router.push("/settings/notifications")}
        accessibilityLabel="Notifications"
      >
        <DynamicIcon name="bell" size={20} color={C.onSurface} strokeWidth={2} />
      </TouchableOpacity>
    </View>
  );
}
