/** "Pika wrapped": a year in review as tap-through story cards. Each card can be shared as an image. */
import * as Sharing from "expo-sharing";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { DynamicIcon } from "@/components/Icon";
import { showAlert } from "@/components/ui/AlertDialog";
import { WrapCardView } from "@/components/wrap/WrapCardView";
import { useFormatMoney } from "@/lib/format-currency";
import { buildWrapCards } from "@/lib/year-wrap";
import { useYearWrap } from "@/services/gql/analytics/analytics.service";

export default function WrapScreen() {
  const params = useLocalSearchParams<{ year: string }>();
  const parsed = Number(params.year);
  const year = Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100 ? parsed : new Date().getFullYear();
  const { wrap, loading, error } = useYearWrap(year);
  const fmtMoney = useFormatMoney();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  const cardRef = useRef<View>(null);

  const cards = useMemo(() => (wrap ? buildWrapCards(wrap, (n) => fmtMoney(n)) : []), [wrap, fmtMoney]);
  const card = cards[Math.min(index, Math.max(cards.length - 1, 0))];

  const cardW = width - 32;
  const cardH = Math.min(height - insets.top - insets.bottom - 150, cardW * 1.7);

  const go = (delta: number) => {
    const next = index + delta;
    if (next < 0) return;
    if (next >= cards.length) {
      router.back();
      return;
    }
    setIndex(next);
  };

  const share = async () => {
    if (!cardRef.current || sharing) return;
    setSharing(true);
    try {
      const uri = await captureRef(cardRef, { format: "png", quality: 1, result: "tmpfile" });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: `My ${year} on Pika` });
    } catch (e) {
      showAlert({ title: "Couldn't share", message: e instanceof Error ? e.message : "Try again." });
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#0b1020", paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }}>
      <StatusBar style="light" />

      {/* Progress segments + close */}
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {cards.map((c, i) => (
            <View
              key={c.key}
              style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= index ? "#ffffff" : "rgba(255,255,255,0.25)" }}
            />
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ color: "#ffffff", fontWeight: "700", fontSize: 16, flex: 1 }}>{year} wrapped</Text>
          <TouchableOpacity onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close">
            <DynamicIcon name="x" size={24} color="#ffffff" strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        {loading && !wrap ? (
          <ActivityIndicator color="#ffffff" />
        ) : error && !wrap ? (
          <Text style={{ color: "#ffffff", paddingHorizontal: 32, textAlign: "center" }}>Couldn't load your wrap. Check your connection and try again.</Text>
        ) : card ? (
          <View>
            <View ref={cardRef} collapsable={false} style={{ borderRadius: 24 }}>
              <WrapCardView card={card} year={year} width={cardW} height={cardH} />
            </View>
            {/* Tap left third to go back, the rest to go forward */}
            <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" }}>
              <Pressable style={{ flex: 1 }} onPress={() => go(-1)} accessibilityLabel="Previous" />
              <Pressable style={{ flex: 2 }} onPress={() => go(1)} accessibilityLabel="Next" />
            </View>
          </View>
        ) : null}
      </View>

      {card ? (
        <View style={{ paddingHorizontal: 16 }}>
          <TouchableOpacity
            onPress={share}
            disabled={sharing}
            activeOpacity={0.85}
            style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff", borderRadius: 999, paddingVertical: 14 }}
          >
            {sharing ? <ActivityIndicator color="#0b1020" /> : <DynamicIcon name="share-2" size={18} color="#0b1020" strokeWidth={2} />}
            <Text style={{ color: "#0b1020", fontWeight: "700", fontSize: 15 }}>Share this card</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
