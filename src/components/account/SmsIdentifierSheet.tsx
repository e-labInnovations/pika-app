import React, { useState } from "react";
import { ActivityIndicator, Modal, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "@/components/Icon";
import { ModalKeyboardView } from "@/components/ui/ModalKeyboardView";
import { apolloClient } from "@/services/gql/client/client";
import { SmsIdentifyDocument } from "@/services/gql/types/graphql";
import { useColors } from "@/theme/colors";

type Identify = {
  found: boolean;
  provider: string | null;
  identifiers: string[];
  matchedAccount: { id: string; name: string } | null;
  conflicts: { identifier: string; account: { id: string; name: string } }[];
};

/** Same normalisation as the server: "X7497" / "xx7497" → "7497". */
export function identifierKey(raw: string): string {
  const t = raw.trim().toLowerCase();
  const digits = t.replace(/\D/g, "");
  return /^x*\d+$/.test(t) && digits.length >= 4 ? digits.slice(-4) : t;
}

/** Adds `found` to a "X7497, gpay" field, skipping ones it already has in any spelling. */
export function mergeIdentifiers(current: string, found: string[]): string {
  const parts = current.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  const have = new Set(parts.map(identifierKey));
  const add = found.filter((f) => !have.has(identifierKey(f)));
  return [...parts, ...add].join(", ");
}

/**
 * "Add from an SMS": paste one bank SMS for this account and its identifiers (card or
 * account number ending, wallet keyword) are read by the server's own SMS parser.
 */
export function SmsIdentifierSheet({
  visible,
  accountId,
  onClose,
  onAdd,
}: {
  visible: boolean;
  /** The account being edited (left out of conflicts); undefined while adding one. */
  accountId?: string;
  onClose: () => void;
  onAdd: (identifiers: string[]) => void;
}) {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Identify | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setText("");
    setResult(null);
    setError(null);
    onClose();
  };

  const read = async (body: string) => {
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await apolloClient.query({
        query: SmsIdentifyDocument,
        variables: { body, account: accountId ?? null },
        fetchPolicy: "no-cache",
      });
      setResult((data?.smsIdentify ?? null) as Identify | null);
    } catch (e: any) {
      setError(e?.message ?? "Could not read it.");
    } finally {
      setBusy(false);
    }
  };

  const ids = result?.identifiers ?? [];
  const matchedElsewhere = result?.matchedAccount && result.matchedAccount.id !== accountId ? result.matchedAccount : null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <ModalKeyboardView fillColor={C.surfaceLow} style={{ justifyContent: "flex-end" }}>
        <TouchableOpacity
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={close}
        />
        <View
          style={{
            backgroundColor: C.surfaceLow,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 20,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
            gap: 14,
          }}
        >
          <View className="flex-row items-center gap-2">
            <DynamicIcon name="message-square-text" size={18} color={C.primary} />
            <Text className="text-[17px] font-bold text-on-surface flex-1">Add from an SMS</Text>
            <TouchableOpacity onPress={close} accessibilityLabel="Close">
              <DynamicIcon name="x" size={20} color={C.onSurfaceVariant} />
            </TouchableOpacity>
          </View>
          <Text className="text-[13px] text-on-surface-variant">
            Long-press to paste one bank or Pluxee SMS for this account. Pika reads the account or card ending from it.
          </Text>

          <TextInput
            value={text}
            onChangeText={(t) => {
              setText(t);
              setResult(null);
            }}
            placeholder="Debited Rs 45.00 from a/c X7497 on …"
            placeholderTextColor={C.outline}
            multiline
            className="rounded-xl bg-surface-mid px-3 py-2.5 text-[14px] text-on-surface"
            style={{ minHeight: 90, textAlignVertical: "top" }}
          />

          {busy ? (
            <ActivityIndicator color={C.primary} />
          ) : error ? (
            <Text className="text-[13px]" style={{ color: "#ef4444" }}>{error}</Text>
          ) : result ? (
            !result.found ? (
              <Text className="text-[13px] text-on-surface-variant">
                That doesn&apos;t look like a bank SMS Pika knows. Copy a debit or credit SMS from your bank or Pluxee.
              </Text>
            ) : !ids.length ? (
              <Text className="text-[13px] text-on-surface-variant">
                This SMS doesn&apos;t name an account. Try another one, e.g. a debit with &quot;a/c X1234&quot;.
              </Text>
            ) : (
              <View className="gap-1.5">
                <Text className="text-[14px] text-on-surface">
                  Found: <Text className="font-bold">{ids.join(", ")}</Text>
                </Text>
                {matchedElsewhere ? (
                  <Text className="text-[12px] text-on-surface-variant">
                    These SMS go to {matchedElsewhere.name} today.
                  </Text>
                ) : null}
                {result.conflicts.map((c) => (
                  <Text key={c.identifier + c.account.id} className="text-[12px]" style={{ color: "#f59e0b" }}>
                    {c.identifier} is already on {c.account.name}; remove it there or that account keeps winning.
                  </Text>
                ))}
              </View>
            )
          ) : null}

          <View className="flex-row gap-2">
            {ids.length ? (
              <TouchableOpacity
                onPress={() => {
                  onAdd(ids);
                  close();
                }}
                activeOpacity={0.75}
                className="flex-1 items-center justify-center rounded-xl py-3"
                style={{ backgroundColor: C.primaryBright }}
              >
                <Text className="text-[14px] font-semibold" style={{ color: "#fff" }}>Add {ids.join(", ")}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => read(text)}
                disabled={!text.trim() || busy}
                activeOpacity={0.75}
                className="flex-1 items-center justify-center rounded-xl py-3"
                style={{ backgroundColor: text.trim() ? C.primaryBright : C.surfaceMid }}
              >
                <Text className="text-[14px] font-semibold" style={{ color: text.trim() ? "#fff" : C.onSurfaceVariant }}>
                  Read
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </ModalKeyboardView>
    </Modal>
  );
}
