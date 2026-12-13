/** One "Pika wrapped" story card. Fixed colours so the shared image looks the same in any theme. */
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Text, View } from "react-native";
import type { WrapCard } from "@/lib/year-wrap";
import { DynamicIcon } from "../Icon";
import { PikaLogo } from "../PikaLogo";

const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

export function WrapCardView({ card, year, width, height }: { card: WrapCard; year: number; width: number; height: number }) {
  return (
    <LinearGradient
      colors={card.colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width, height, borderRadius: 24, padding: 28, justifyContent: "space-between", overflow: "hidden" }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <PikaLogo size={24} />
        <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 15 }}>Pika</Text>
        <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 13, marginLeft: "auto" }}>{year} wrapped</Text>
      </View>

      <View style={{ gap: 12 }}>
        <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 16, fontWeight: "600" }}>{card.kicker}</Text>
        <Text style={{ color: "#ffffff", fontSize: 40, fontWeight: "900", lineHeight: 46 }} numberOfLines={3} adjustsFontSizeToFit>
          {card.headline}
        </Text>
        {card.lines.map((l) => (
          <Text key={l} style={{ color: "rgba(255,255,255,0.9)", fontSize: 16 }}>
            {l}
          </Text>
        ))}

        {card.items?.length ? (
          <View style={{ gap: 10, marginTop: 8 }}>
            {card.items.map((it, i) => (
              <View
                key={it.label}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 14, padding: 12 }}
              >
                <Text style={{ color: "#ffffff", fontWeight: "900", fontSize: 18, width: 18 }}>{i + 1}</Text>
                {it.icon ? <DynamicIcon name={it.icon} size={20} color="#ffffff" strokeWidth={2} /> : null}
                <Text style={{ color: "#ffffff", fontWeight: "700", fontSize: 15, flex: 1 }} numberOfLines={1}>
                  {it.label}
                </Text>
                <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 13 }}>{it.value}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {card.bars?.length ? (
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, height: 120, marginTop: 12 }}>
            {card.bars.map((b, i) => (
              <View key={i} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <View
                  style={{
                    width: "100%",
                    height: Math.max(4, b * 100),
                    borderRadius: 4,
                    backgroundColor: b >= 0.999 ? "#ffffff" : "rgba(255,255,255,0.4)",
                  }}
                />
                <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 10 }}>{MONTH_LETTERS[i]}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <Text style={{ color: "rgba(255,255,255,0.6)", fontSize: 12 }}>pika.elabins.com</Text>
    </LinearGradient>
  );
}
