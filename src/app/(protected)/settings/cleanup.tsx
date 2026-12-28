/**
 * Settings → Clean up: what the server found to tidy — likely duplicate transactions,
 * and categories that are rarely used or mean the same thing.
 */
import { router } from "expo-router";
import React from "react";
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CleanupHeader } from "@/components/cleanup/CleanupHeader";
import { DynamicIcon } from "@/components/Icon";
import { useCategoryCleanup, useDuplicateGroups } from "@/services/gql/cleanup/cleanup.service";
import { useColors } from "@/theme/colors";

function Row({
  icon,
  color,
  title,
  detail,
  loading,
  onPress,
}: {
  icon: string;
  color: string;
  title: string;
  detail: string;
  loading: boolean;
  onPress: () => void;
}) {
  const C = useColors();
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} className="flex-row items-center gap-3 rounded-2xl bg-surface-mid p-4">
      <View className="w-10 h-10 rounded-xl items-center justify-center" style={{ backgroundColor: `${color}22` }}>
        <DynamicIcon name={icon} size={18} color={color} />
      </View>
      <View className="flex-1 min-w-0">
        <Text className="text-[15px] font-semibold text-on-surface">{title}</Text>
        {loading ? (
          <ActivityIndicator size="small" color={C.onSurfaceVariant} style={{ alignSelf: "flex-start", marginTop: 2 }} />
        ) : (
          <Text className="text-[12px] text-on-surface-variant mt-0.5">{detail}</Text>
        )}
      </View>
      <DynamicIcon name="chevron-right" size={18} color={C.outlineVariant} />
    </TouchableOpacity>
  );
}

export default function CleanupScreen() {
  const insets = useSafeAreaInsets();
  const { groups, loading: loadingGroups } = useDuplicateGroups();
  const { cleanup, loading: loadingCats } = useCategoryCleanup();
  const similar = cleanup?.similar.length ?? 0;
  const unused = cleanup?.unused.length ?? 0;

  return (
    <View className="flex-1 bg-surface">
      <CleanupHeader title="Clean up" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 24, gap: 12 }}>
        <Text className="text-[13px] text-on-surface-variant px-1">
          Payments recorded twice, and categories you could merge or put away. Nothing changes until you choose.
        </Text>
        <Row
          icon="copy"
          color="#ef4444"
          title="Duplicates"
          loading={loadingGroups && !groups.length}
          detail={groups.length ? `${groups.length} possible duplicate${groups.length === 1 ? "" : "s"} in the last year` : "Nothing looks recorded twice"}
          onPress={() => router.push("/settings/duplicates")}
        />
        <Row
          icon="folder"
          color="#10b981"
          title="Categories"
          loading={loadingCats && !cleanup}
          detail={
            similar || unused
              ? [similar && `${similar} to merge`, unused && `${unused} rarely used`].filter(Boolean).join(" · ")
              : "Your categories look tidy"
          }
          onPress={() => router.push("/settings/category-cleanup")}
        />
      </ScrollView>
    </View>
  );
}
