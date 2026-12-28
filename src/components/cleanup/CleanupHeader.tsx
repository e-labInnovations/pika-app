import { router } from "expo-router";
import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "../Icon";
import { useColors } from "../../theme/colors";

/** Back button + title, as the other settings screens draw it. */
export function CleanupHeader({ title }: { title: string }) {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);
  return (
    <View style={{ paddingTop: topPad }} className="px-5 pb-3 bg-surface">
      <View className="flex-row items-center gap-3">
        <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7} className="w-9 h-9 rounded-full items-center justify-center bg-surface-mid">
          <DynamicIcon name="chevron-left" size={20} color={C.onSurface} />
        </TouchableOpacity>
        <Text className="flex-1 text-[20px] font-black tracking-[-0.5px] text-on-surface">{title}</Text>
      </View>
    </View>
  );
}
