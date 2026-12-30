import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { AMBER, PanelButton, PanelLink, type NeedsRow } from "./shared";
import { useFormatMoney } from "../../../lib/format-currency";
import { usePendingAIPrefill } from "../../../context/AIPrefillBridgeContext";
import { useGetAccounts } from "../../../services/gql/accounts/accounts.service";
import { useBalanceMismatches } from "../../../services/gql/sms/sms.service";
import type { GetBalanceChecksQuery } from "../../../services/gql/types/graphql";

type Mismatch = GetBalanceChecksQuery["balanceChecks"][number];

// SMS ids whose mismatch the user hid; a newer SMS balance brings the row back. Same key as BalanceMismatchCard.
const HIDDEN_KEY = "balance_check_hidden";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Accounts whose latest bank SMS balance disagrees with Pika (was BalanceMismatchCard), one row each. */
export function useMismatchRows(): NeedsRow[] {
  const fmt = useFormatMoney();
  const { mismatches } = useBalanceMismatches();
  const { accounts } = useGetAccounts({ limit: 100 });
  const { setPending: setPrefill } = usePendingAIPrefill();
  const [hidden, setHidden] = useState<string[] | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(HIDDEN_KEY)
      .then((v) => setHidden(v ? JSON.parse(v) : []))
      .catch(() => setHidden([]));
  }, []);

  if (!hidden) return [];
  const visible = mismatches.filter((m) => !hidden.includes(m.sms));

  const hide = (m: Mismatch) => {
    // Keep only ids still reported, so the list doesn't grow forever.
    const next = [...hidden.filter((id) => mismatches.some((x) => x.sms === id)), m.sms];
    setHidden(next);
    SecureStore.setItemAsync(HIDDEN_KEY, JSON.stringify(next)).catch(() => {});
  };

  const findIt = (m: Mismatch) =>
    router.push({
      pathname: "/transactions",
      params: {
        accountId: m.account,
        ...(m.lastMatchedAt ? { dateFrom: m.lastMatchedAt, dateTo: new Date().toISOString() } : {}),
      },
    });

  const add = (m: Mismatch) => {
    setPrefill({
      values: {
        title: "Balance adjustment",
        amount: Math.abs(m.difference).toFixed(2),
        type: m.difference > 0 ? "income" : "expense",
        date: new Date(m.asOf),
        account: accounts?.find((a) => a.id === m.account) ?? null,
        note: `Bank balance ${m.bankBalance.toFixed(2)} vs Pika ${m.pikaBalance.toFixed(2)}`,
      },
    });
    router.push("/add");
  };

  return visible.map((m) => {
    const name = m.accountName ?? "Account";
    // Bank has more than Pika → money in is missing; bank has less → a spend is missing.
    const label = m.difference > 0 ? "more in bank" : "less in bank";
    return {
      key: `mismatch-${m.account}`,
      icon: "triangle-alert",
      color: AMBER,
      title: `${name} balance is off`,
      subtitle: `${fmt(Math.abs(m.difference))} ${label} than in Pika`,
      cta: "Check",
      ctaLabel: `Check ${name} balance`,
      panel: (
        <View className="gap-2">
          <Text className="text-[12px] text-on-surface-variant" numberOfLines={1}>
            Bank {fmt(m.bankBalance)} · Pika {fmt(m.pikaBalance)}
          </Text>
          <Text className="text-[12px] text-on-surface-variant">
            {m.lastMatchedAt ? `Matched until ${when(m.lastMatchedAt)}` : `As of ${when(m.asOf)}`}
          </Text>
          <View className="flex-row gap-2">
            <PanelButton label="Find it" icon="search" flex onPress={() => findIt(m)} />
            <PanelButton label="Add difference" icon="plus" variant="primary" flex onPress={() => add(m)} />
          </View>
          <PanelLink label="Hide until the next bank SMS" onPress={() => hide(m)} />
        </View>
      ),
    };
  });
}
