/** Home: "Your 2026 wrapped" banner, shown in December (this year) and January (last year). */
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { wrapYearFor } from "@/lib/year-wrap";
import { DynamicIcon } from "../Icon";

export function WrapBanner() {
  const year = wrapYearFor(new Date());
  if (year == null) return null;
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={() => router.push({ pathname: "/wrap/[year]", params: { year: String(year) } })}>
      <LinearGradient
        colors={["#4a90e2", "#8b5cf6"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: 16, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" }}>
          <DynamicIcon name="sparkles" size={20} color="#ffffff" strokeWidth={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 16 }}>Your {year} wrapped</Text>
          <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 13 }}>Your year in money, card by card</Text>
        </View>
        <DynamicIcon name="chevron-right" size={20} color="#ffffff" strokeWidth={2} />
      </LinearGradient>
    </TouchableOpacity>
  );
}
