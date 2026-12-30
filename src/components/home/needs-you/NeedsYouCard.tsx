import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DynamicIcon } from "../../Icon";
import { useColors } from "../../../theme/colors";
import { pageRows } from "../../../lib/home";
import type { NeedsRow } from "./shared";
import { useAutoAddedRows } from "./useAutoAddedRows";
import { useCategoryReviewRows } from "./useCategoryReviewRows";
import { useMismatchRows } from "./useMismatchRows";
import { useRecurringRows } from "./useRecurringRows";
import { useWalletCheckRows } from "./useWalletCheckRows";

function Row({
  row,
  open,
  onToggle,
}: {
  row: NeedsRow;
  open: boolean;
  onToggle: () => void;
}) {
  const C = useColors();
  const press = row.panel ? onToggle : row.onPress;
  return (
    <View className="rounded-[14px] bg-surface-high">
      <View
        className="flex-row items-center gap-3 pl-3 pr-2 py-2"
        style={{ minHeight: 52 }}
      >
        <View
          className="w-8 h-8 rounded-[10px] items-center justify-center"
          style={{ backgroundColor: `${row.color}26` }}
        >
          <DynamicIcon
            name={row.icon}
            size={16}
            color={row.color}
            strokeWidth={2}
          />
        </View>
        <View className="flex-1 min-w-0" style={{ gap: 2 }}>
          <Text
            className="text-[14px] font-semibold text-on-surface"
            numberOfLines={1}
          >
            {row.title}
          </Text>
          {row.subtitle ? (
            <Text
              className="text-[12px]"
              style={{ color: row.subtitleColor ?? C.onSurfaceVariant }}
              numberOfLines={open ? 3 : 1}
            >
              {row.subtitle}
            </Text>
          ) : null}
        </View>
        {row.cta || row.panel ? (
          <TouchableOpacity
            onPress={press}
            disabled={row.busy}
            activeOpacity={0.75}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={
              open ? `Close ${row.title}` : (row.ctaLabel ?? row.cta)
            }
            accessibilityState={row.panel ? { expanded: open } : undefined}
            className="h-9 px-3 rounded-full items-center justify-center"
            style={{ backgroundColor: C.surfaceHighest }}
          >
            <Text
              className="text-[13px] font-bold"
              style={{ color: C.primary }}
            >
              {open ? "Close" : row.cta}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {open && row.panel ? (
        <View className="px-3 pb-3">{row.panel}</View>
      ) : null}
    </View>
  );
}

/**
 * "Needs you": one list of things to act on, from what used to be separate Home cards
 * (monthly payments, balance mismatches, auto-added SMS, category review, cash count).
 * Rows with more than one action open inline. Top four, then "Show N more". Nothing when empty.
 */
export function NeedsYouCard() {
  const C = useColors();
  const recurring = useRecurringRows();
  const mismatch = useMismatchRows();
  const autoAdded = useAutoAddedRows();
  const categories = useCategoryReviewRows();
  const wallet = useWalletCheckRows();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const rows = [
    ...recurring.due,
    ...mismatch,
    ...autoAdded,
    ...categories,
    ...wallet,
    ...recurring.suggestions,
  ];
  if (!rows.length) return null;
  const { shown, more } = pageRows(rows, expanded);

  return (
    <View className="rounded-[20px] bg-surface-mid p-3.5" style={{ gap: 8 }}>
      <View className="flex-row items-center justify-between px-0.5">
        <Text
          className="text-[15px] font-bold text-on-surface"
          accessibilityRole="header"
        >
          Needs you
        </Text>
        <Text className="text-[12px] text-on-surface-variant">
          {rows.length} item{rows.length === 1 ? "" : "s"}
        </Text>
      </View>
      {shown.map((r) => (
        <Row
          key={r.key}
          row={r}
          open={openKey === r.key}
          onToggle={() => setOpenKey((k) => (k === r.key ? null : r.key))}
        />
      ))}
      {(more > 0 || (expanded && rows.length > 4)) && (
        <TouchableOpacity
          onPress={() => setExpanded((v) => !v)}
          activeOpacity={0.7}
          accessibilityRole="button"
          className="items-center justify-center"
          style={{ minHeight: 44 }}
        >
          <Text className="text-[13px] font-bold" style={{ color: C.primary }}>
            {more > 0 ? `Show ${more} more` : "Show less"}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
