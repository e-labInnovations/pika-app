import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { PanelButton, PanelLink, type NeedsRow } from "./shared";
import { showAlert } from "../../ui/AlertDialog";
import { formValuesToMutationInput, type TxFormValues } from "../../transaction/TransactionForm";
import { useColors } from "../../../theme/colors";
import { useFormatMoney } from "../../../lib/format-currency";
import { usePendingAIPrefill } from "../../../context/AIPrefillBridgeContext";
import { useGetAccounts } from "../../../services/gql/accounts/accounts.service";
import { useGetCategories } from "../../../services/gql/categories/categories.service";
import { useCreateTransaction } from "../../../services/gql/transactions/transactions.service";
import type { AccountFieldsFragment } from "../../../services/gql/types/graphql";

// Accounts holding cash: nothing (no bank SMS) tells Pika when their balance drifts.
const CASH = /wallet|cash|purse/i;
const EVERY_MS = 30 * 86_400_000;
const SNOOZE_MS = 3 * 86_400_000;
// Same keys as WalletCheckCard.
const key = (accountId: string) => `cash_check_${accountId}`;

/** Once a month (was WalletCheckCard): "how much cash do you have?", adding an adjustment for the difference. */
export function useWalletCheckRows(): NeedsRow[] {
  const C = useColors();
  const fmt = useFormatMoney();
  const { accounts } = useGetAccounts({ limit: 100 });
  const { categories } = useGetCategories({ limit: 500, sort: "name" });
  const { createTransaction } = useCreateTransaction();
  const { setPending: setPrefill } = usePendingAIPrefill();
  // Account id → time it may be asked about again.
  const [nextAsk, setNextAsk] = useState<Record<string, number> | null>(null);
  const [counted, setCounted] = useState("");
  const [saving, setSaving] = useState(false);

  const wallets = (accounts ?? []).filter((a) => a.isActive !== false && !a.smsIdentifiers && CASH.test(a.name));

  useEffect(() => {
    if (!wallets.length) return;
    Promise.all(wallets.map((w) => SecureStore.getItemAsync(key(w.id)).catch(() => null))).then((vals) =>
      setNextAsk(Object.fromEntries(wallets.map((w, i) => [w.id, vals[i] ? Number(vals[i]) : 0]))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallets.map((w) => w.id).join(",")]);

  const wallet = nextAsk ? wallets.find((w) => (nextAsk[w.id] ?? 0) <= Date.now()) : undefined;
  if (!wallet) return [];
  const pika = wallet.balance ?? 0;

  const later = async (account: AccountFieldsFragment, ms: number) => {
    const at = Date.now() + ms;
    setNextAsk((n) => ({ ...(n ?? {}), [account.id]: at }));
    setCounted("");
    await SecureStore.setItemAsync(key(account.id), String(at)).catch(() => {});
  };

  const save = async () => {
    const actual = parseFloat(counted.replace(/,/g, ""));
    if (!Number.isFinite(actual) || actual < 0) {
      showAlert({ title: "Enter the cash you have", message: "A number, e.g. 1250" });
      return;
    }
    const diff = Math.round((actual - pika) * 100) / 100;
    if (Math.abs(diff) < 0.01) return later(wallet, EVERY_MS);

    const type = diff > 0 ? "income" : "expense";
    const category =
      (categories ?? []).find((c) => c.type === type && c.parent && /^(other|misc)/i.test(c.name)) ?? null;
    const values: TxFormValues = {
      title: "Cash adjustment",
      amount: Math.abs(diff).toFixed(2),
      date: new Date(),
      type,
      category,
      account: wallet,
      toAccount: null,
      person: null,
      paidBy: null,
      shares: [],
      tags: [],
      note: `Counted ${actual.toFixed(2)}, Pika had ${pika.toFixed(2)}`,
      existingAttachments: [],
    };
    if (!category) {
      // No "Other" category to file it under: let the user pick one.
      setPrefill({ values });
      await later(wallet, EVERY_MS);
      router.push("/add");
      return;
    }
    setSaving(true);
    try {
      await createTransaction({ data: formValuesToMutationInput(values, []) });
      await later(wallet, EVERY_MS);
    } catch (err: any) {
      showAlert({ title: "Could not save", message: err?.message ?? "Something went wrong." });
    } finally {
      setSaving(false);
    }
  };

  const typed = parseFloat(counted.replace(/,/g, ""));
  const differs = counted.trim() !== "" && Number.isFinite(typed) && Math.abs(typed - pika) >= 0.01;

  return [
    {
      key: `wallet-${wallet.id}`,
      icon: "wallet",
      color: C.secondary,
      title: "Count your cash",
      subtitle: `Pika says ${wallet.name} has ${fmt(pika)}`,
      cta: "Count",
      ctaLabel: `Count cash in ${wallet.name}`,
      panel: (
        <View className="gap-2">
          <Text className="text-[13px] text-on-surface-variant">How much do you have?</Text>
          <View className="flex-row gap-2">
            <TextInput
              value={counted}
              onChangeText={setCounted}
              placeholder={pika.toFixed(0)}
              placeholderTextColor={C.onSurfaceVariant}
              keyboardType="decimal-pad"
              accessibilityLabel={`Cash in ${wallet.name}`}
              className="flex-1 rounded-xl bg-surface px-3 text-[15px] text-on-surface"
              style={{ minHeight: 44 }}
            />
            {counted.trim() ? (
              <PanelButton label="Save" variant="primary" busy={saving} onPress={save} />
            ) : (
              <PanelButton label="It matches" onPress={() => later(wallet, EVERY_MS)} />
            )}
          </View>
          {differs && (
            <Text className="text-[12px] text-on-surface-variant">
              Adds a {fmt(Math.abs(typed - pika))} cash adjustment ({typed > pika ? "money in" : "spent"}).
            </Text>
          )}
          <PanelLink label="Ask me later" onPress={() => later(wallet, SNOOZE_MS)} />
        </View>
      ),
    },
  ];
}
