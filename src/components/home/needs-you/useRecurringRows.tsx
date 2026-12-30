import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { AMBER, PanelButton, type NeedsRow } from "./shared";
import { showAlert } from "../../ui/AlertDialog";
import { useSmsLookups } from "../../sms/preview";
import { useColors } from "../../../theme/colors";
import { useFormatMoney } from "../../../lib/format-currency";
import { scheduleReminderNotifications } from "../../../lib/reminder-notifications";
import { usePendingAIPrefill } from "../../../context/AIPrefillBridgeContext";
import { useCreateReminder, useGetReminders } from "../../../services/gql/reminders/reminders.service";
import {
  useRecurringOverview,
  type RecurringDue,
  type RecurringSuggestion,
} from "../../../services/gql/reminders/recurring.service";
import {
  Reminder_recurrenceType_MutationInput,
  Reminder_type_MutationInput,
} from "../../../services/gql/types/graphql";

const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const daysUntil = (iso: string) =>
  Math.ceil((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);

/**
 * Monthly payments (was RecurringCard): tracked ones due soon or looking missed (Add), and
 * patterns found in history to track (Not monthly / Remind me). Also keeps local due-day
 * notifications in sync with the tracked reminders.
 */
export function useRecurringRows(): { due: NeedsRow[]; suggestions: NeedsRow[] } {
  const C = useColors();
  const fmt = useFormatMoney();
  const find = useSmsLookups();
  const { suggestions, due, refetch } = useRecurringOverview();
  const { data: tracked } = useGetReminders({
    where: { isRecurring: { equals: true }, archived: { not_equals: true } },
    limit: 100,
  });
  const { createReminder } = useCreateReminder();
  const { setPending: setPrefill } = usePendingAIPrefill();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (tracked?.docs) scheduleReminderNotifications(tracked.docs.filter(Boolean) as any[]);
  }, [tracked]);

  const save = async (s: RecurringSuggestion, archived: boolean) => {
    setBusy(s.key);
    try {
      await createReminder({
        data: {
          title: s.title,
          amount: s.amount,
          type: s.type === "income" ? Reminder_type_MutationInput.income : Reminder_type_MutationInput.expense,
          category: s.category,
          account: s.account,
          date: s.nextDue,
          nextDueDate: s.nextDue,
          isRecurring: true,
          recurrencePeriod: 1,
          recurrenceType: Reminder_recurrenceType_MutationInput.monthly,
          archived,
        },
      });
      await refetch();
    } catch (err: any) {
      showAlert({ title: "Could not save", message: err?.message ?? "Something went wrong." });
    } finally {
      setBusy(null);
    }
  };

  const add = (d: RecurringDue) => {
    setPrefill({
      values: {
        title: d.title,
        amount: d.amount ? String(parseFloat(d.amount)) : "",
        type: d.type === "income" ? "income" : "expense",
        date: new Date(),
        category: find.category(d.category),
        account: find.account(d.account),
      },
    });
    router.push("/add");
  };

  const dueRows: NeedsRow[] = due.map((d) => {
    const n = daysUntil(d.nextDue);
    const income = d.type === "income";
    const verb = income ? "expected" : "due";
    const when =
      d.status === "missing"
        ? `${verb} ${shortDate(d.nextDue)}, not in Pika yet`
        : n <= 0
          ? `${verb} today`
          : `${verb} in ${n} day${n === 1 ? "" : "s"}`;
    return {
      key: `due-${d.reminder}`,
      icon: "repeat",
      color: d.status === "missing" ? AMBER : income ? C.secondary : C.tertiary,
      title: d.title,
      subtitle: d.amount ? `${fmt(parseFloat(d.amount))} · ${when}` : when.charAt(0).toUpperCase() + when.slice(1),
      subtitleColor: d.status === "missing" ? AMBER : undefined,
      // Add only once it's due or missed: adding an upcoming bill would log it before it happens.
      ...(d.status === "missing" || n <= 0
        ? { cta: "Add", ctaLabel: `Add ${d.title}`, onPress: () => add(d) }
        : {}),
    };
  });

  const suggestionRows: NeedsRow[] = suggestions.map((s) => ({
    key: `sug-${s.key}`,
    icon: "repeat",
    color: C.primary,
    title: `Looks monthly: ${s.title}`,
    subtitle: `About ${fmt(parseFloat(s.amount))} around the ${ordinal(s.day)}`,
    cta: "Track?",
    ctaLabel: `Track ${s.title} as monthly`,
    panel: (
      <View className="gap-2">
        <Text className="text-[13px] text-on-surface">Remind you about it every month?</Text>
        <View className="flex-row gap-2">
          <PanelButton label="Not monthly" variant="muted" flex disabled={busy === s.key} onPress={() => save(s, true)} />
          <PanelButton label="Remind me" variant="primary" flex busy={busy === s.key} onPress={() => save(s, false)} />
        </View>
      </View>
    ),
  }));

  return { due: dueRows, suggestions: suggestionRows };
}
