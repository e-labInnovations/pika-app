import { useApolloClient } from "@apollo/client/react";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useState } from "react";
import { Platform, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccountsRow } from "@/components/home/AccountsRow";
import { BalanceMonthCard } from "@/components/home/BalanceMonthCard";
import { HomeHeader } from "@/components/home/HomeHeader";
import { HomeTip } from "@/components/home/HomeTip";
import { NeedsYouCard } from "@/components/home/needs-you/NeedsYouCard";
import { OwedToYouCard } from "@/components/home/OwedToYouCard";
import { RecentCard } from "@/components/home/RecentCard";
import { SmsDeck } from "@/components/home/SmsDeck";
import { WrapBanner } from "@/components/home/WrapBanner";
import { useGetDashboardSummary } from "@/services/gql/analytics/analytics.service";
import { useGetAccounts } from "@/services/gql/accounts/accounts.service";
import { useColors } from "@/theme/colors";

/**
 * Home: bank SMS to review, what needs you, balance + this month, accounts, recent
 * transactions, one note, who owes you, and the seasonal wrap. The charts and lists that
 * used to be here live in Insights; the AI assistant opens from the + tab.
 */
export default function HomeScreen() {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const topPad = insets.top || (Platform.OS === "ios" ? 44 : 24);

  const apolloClient = useApolloClient();
  const [showBalance, setShowBalance] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { data: dashboard, loading: dashboardLoading, refetch: refetchDashboard } = useGetDashboardSummary();
  const { accounts, loading: accountsLoading, refetch: refetchAccounts } = useGetAccounts({
    limit: 20,
    sort: "-updatedAt",
  });
  const pulse = dashboard?.monthlyPulse;

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refetchDashboard(), refetchAccounts(), apolloClient.refetchQueries({ include: "active" })]);
    setRefreshing(false);
  }, [refetchDashboard, refetchAccounts, apolloClient]);

  return (
    <View style={[s.root, { backgroundColor: C.surface }]}>
      <StatusBar style="auto" />
      <HomeHeader topPad={topPad} />
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <SmsDeck />
        <NeedsYouCard />
        <BalanceMonthCard
          showBalance={showBalance}
          onToggle={() => setShowBalance((v) => !v)}
          totalBalance={dashboard?.totalBalance}
          balanceChangePercent={dashboard?.balanceChangePercent}
          income={pulse?.income}
          expenses={pulse?.expenses}
          surplus={pulse?.surplus}
          monthName={pulse?.monthName}
          loading={dashboardLoading}
        />
        <AccountsRow showBalance={showBalance} accounts={accounts} loading={accountsLoading} />
        <RecentCard />
        <HomeTip />
        <OwedToYouCard showBalance={showBalance} />
        <WrapBanner />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 16 },
});
