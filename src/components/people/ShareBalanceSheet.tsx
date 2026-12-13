/**
 * Share a person's balance with them: a balance card image, or a PDF statement for a
 * period. Both are meant for the friend: names, dates, titles and amounts only.
 */
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { cacheDirectory, moveAsync } from "expo-file-system/legacy";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { useAuth } from "@/context/AuthContext";
import { useFormatMoney } from "@/lib/format-currency";
import {
  STATEMENT_PRESETS,
  balanceLine,
  statementHtml,
  statementRange,
  type StatementPreset,
} from "@/lib/person-share";
import { usePersonStatement } from "@/services/gql/people/people.service";
import { useColors } from "@/theme/colors";
import { DynamicIcon } from "../Icon";
import { PikaLogo } from "../PikaLogo";
import { UserAvatar } from "../UserAvatar";
import { showAlert } from "../ui/AlertDialog";

type OpenShare = { transaction: string; title: string; date?: string | null; remaining: number };

type Props = {
  visible: boolean;
  onClose: () => void;
  person: { id: string; name: string; avatarUrl?: string | null };
  /** Negative: they owe you. */
  balance: number;
  openShares: OpenShare[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today = () => {
  const d = new Date();
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const fileSafe = (s: string) => s.replace(/[^\w-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "person";

/** The image: fixed light colours so it looks the same whatever the app theme. */
function BalanceCard({ person, balance, openShares, fmt }: Omit<Props, "visible" | "onClose"> & { fmt: (n: number) => string }) {
  const owesYou = balance < -0.005;
  const youOwe = balance > 0.005;
  const accent = owesYou ? "#059669" : youOwe ? "#dc2626" : "#4a90e2";
  const shown = openShares.slice(0, 5);
  return (
    <View style={{ backgroundColor: "#ffffff", borderRadius: 20, padding: 20, width: 320 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <PikaLogo size={22} />
          <Text style={{ fontWeight: "800", color: "#4a90e2", fontSize: 15 }}>Pika</Text>
        </View>
        <Text style={{ color: "#6b7280", fontSize: 11 }}>{today()}</Text>
      </View>

      <View style={{ alignItems: "center", marginTop: 18, gap: 8 }}>
        <UserAvatar id={person.id} name={person.name} avatarUrl={person.avatarUrl} size={56} />
        <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>{person.name}</Text>
        <Text style={{ fontSize: 13, color: "#6b7280" }}>
          {owesYou ? "owes you" : youOwe ? "you owe" : "all settled"}
        </Text>
        {(owesYou || youOwe) && (
          <Text style={{ fontSize: 34, fontWeight: "900", color: accent, letterSpacing: -0.5 }}>
            {fmt(Math.abs(balance))}
          </Text>
        )}
      </View>

      {shown.length > 0 && (
        <View style={{ marginTop: 16, backgroundColor: "#f3f4f6", borderRadius: 14, padding: 12, gap: 8 }}>
          <Text style={{ fontSize: 10, fontWeight: "700", color: "#6b7280", letterSpacing: 0.6, textTransform: "uppercase" }}>
            Still open
          </Text>
          {shown.map((s) => (
            <View key={s.transaction} style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 13, color: "#111827" }} numberOfLines={1}>
                {s.title}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#111827" }}>{fmt(s.remaining)}</Text>
            </View>
          ))}
          {openShares.length > shown.length && (
            <Text style={{ fontSize: 11, color: "#6b7280" }}>+{openShares.length - shown.length} more</Text>
          )}
        </View>
      )}

      <Text style={{ marginTop: 14, textAlign: "center", fontSize: 10, color: "#9ca3af" }}>Shared from Pika</Text>
    </View>
  );
}

export function ShareBalanceSheet({ visible, onClose, person, balance, openShares }: Props) {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const fmtMoney = useFormatMoney();
  const fmt = (n: number) => fmtMoney(n);
  const { user } = useAuth();
  const fetchStatement = usePersonStatement();
  const cardRef = useRef<View>(null);
  const [preset, setPreset] = useState<StatementPreset>("last_month");
  const [busy, setBusy] = useState<"image" | "pdf" | null>(null);

  const fail = (what: string, e: unknown) =>
    showAlert({ title: `Couldn't share the ${what}`, message: (e as Error)?.message ?? "Try again." });

  const shareImage = async () => {
    setBusy("image");
    try {
      const uri = await captureRef(cardRef, { format: "png", quality: 1, result: "tmpfile" });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: balanceLine(balance, person.name, fmt) });
    } catch (e) {
      fail("image", e);
    } finally {
      setBusy(null);
    }
  };

  const sharePdf = async () => {
    setBusy("pdf");
    try {
      const range = statementRange(preset);
      const statement = await fetchStatement(person.id, range.from, range.to);
      if (!statement) throw new Error("Statement not available.");
      const html = statementHtml(statement, { fmt, periodLabel: range.label, ownerName: user?.name });
      const { uri } = await Print.printToFileAsync({ html });
      // A readable name for the friend instead of a random one.
      const named = `${cacheDirectory}Pika-${fileSafe(person.name)}-${fileSafe(range.label)}.pdf`;
      await moveAsync({ from: uri, to: named }).catch(() => {});
      await Sharing.shareAsync(named, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: `Statement with ${person.name}` }).catch(
        () => Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" }),
      );
    } catch (e) {
      fail("statement", e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <TouchableOpacity
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={onClose}
        />
        <View
          style={{
            backgroundColor: C.surfaceLow,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: "92%",
            paddingBottom: insets.bottom + 12,
          }}
        >
          <View className="flex-row items-center justify-between px-5 pt-4 pb-2">
            <Text className="text-[17px] font-black text-on-surface">Share with {person.name}</Text>
            <TouchableOpacity onPress={onClose} className="w-8 h-8 rounded-full items-center justify-center bg-surface-mid">
              <DynamicIcon name="x" size={16} color={C.onSurface} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 14 }}>
            <View style={{ alignItems: "center", paddingVertical: 4 }}>
              <View ref={cardRef} collapsable={false} style={{ padding: 12, backgroundColor: "#e8f1fc", borderRadius: 26 }}>
                <BalanceCard person={person} balance={balance} openShares={openShares} fmt={fmt} />
              </View>
            </View>

            <TouchableOpacity
              onPress={shareImage}
              disabled={busy !== null}
              activeOpacity={0.8}
              className="flex-row items-center justify-center gap-2 py-3.5 rounded-2xl"
              style={{ backgroundColor: C.primary, opacity: busy && busy !== "image" ? 0.5 : 1 }}
            >
              {busy === "image" ? <ActivityIndicator color="#fff" /> : <DynamicIcon name="image" size={17} color="#fff" />}
              <Text className="text-[15px] font-bold text-white">Share balance card</Text>
            </TouchableOpacity>

            <View className="rounded-2xl p-4 gap-3" style={{ backgroundColor: C.surfaceMid }}>
              <View className="flex-row items-center gap-2">
                <DynamicIcon name="file-text" size={16} color={C.onSurface} />
                <Text className="text-[14px] font-bold text-on-surface">Statement (PDF)</Text>
              </View>
              <Text className="text-[12px] text-on-surface-variant">
                Every entry with {person.name} in the period, with a running balance. Dates, titles and amounts only.
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {STATEMENT_PRESETS.map((p) => {
                  const on = p.key === preset;
                  return (
                    <TouchableOpacity
                      key={p.key}
                      onPress={() => setPreset(p.key)}
                      activeOpacity={0.75}
                      className="px-3 py-1.5 rounded-full"
                      style={{ backgroundColor: on ? C.primary : C.surfaceHigh }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "600", color: on ? "#fff" : C.onSurface }}>{p.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text className="text-[12px] text-on-surface-variant">{statementRange(preset).label}</Text>
              <TouchableOpacity
                onPress={sharePdf}
                disabled={busy !== null}
                activeOpacity={0.8}
                className="flex-row items-center justify-center gap-2 py-3 rounded-2xl"
                style={{ borderWidth: 1.5, borderColor: C.primary, opacity: busy && busy !== "pdf" ? 0.5 : 1 }}
              >
                {busy === "pdf" ? <ActivityIndicator color={C.primary} /> : <DynamicIcon name="share-2" size={16} color={C.primary} />}
                <Text style={{ fontSize: 15, fontWeight: "700", color: C.primary }}>Share PDF</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
