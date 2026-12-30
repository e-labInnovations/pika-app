/**
 * The + tab's sheet: New transaction, Describe with AI, Scan receipt. Owns the AI Assistant
 * (moved from Home) so it works from any tab: "Use details" parks the parsed values in the
 * AI-prefill bridge and opens Add; a direct "Create" refreshes whatever is on screen.
 */
import { useApolloClient } from "@apollo/client/react";
import { router } from "expo-router";
import React, { useState } from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "./Icon";
import { AIAssistantSheet } from "./transaction/AIAssistantSheet";
import { usePendingAIPrefill } from "../context/AIPrefillBridgeContext";
import { useColors } from "../theme/colors";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Open the Add form (the tab's old tap behaviour). */
  onNewTransaction: () => void;
};

function Option({
  icon,
  color,
  title,
  hint,
  onPress,
}: {
  icon: string;
  color: string;
  title: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      className="flex-row items-center gap-3.5 rounded-2xl bg-surface-high px-3.5 py-2.5"
      style={{ minHeight: 64 }}
    >
      <View className="w-10 h-10 rounded-xl items-center justify-center" style={{ backgroundColor: color }}>
        <DynamicIcon name={icon} size={20} color="#0d1322" strokeWidth={2.25} />
      </View>
      <View className="flex-1" style={{ gap: 2 }}>
        <Text className="text-[15px] font-bold text-on-surface">{title}</Text>
        <Text className="text-[12px] text-on-surface-variant">{hint}</Text>
      </View>
    </TouchableOpacity>
  );
}

export function AddSheet({ visible, onClose, onNewTransaction }: Props) {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const apolloClient = useApolloClient();
  const { setPending: setAIPrefill } = usePendingAIPrefill();
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<"text" | "receipt">("text");

  const openAI = (tab: "text" | "receipt") => {
    setAiTab(tab);
    onClose();
    // Open the AI sheet once this one has slid away: two RN Modals animating at the
    // same moment can leave the second one invisible.
    setTimeout(() => setAiOpen(true), 300);
  };

  return (
    <>
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" }}
            activeOpacity={1}
            onPress={onClose}
            accessibilityLabel="Close"
          />
          <View
            className="bg-surface-mid px-4 pt-3"
            style={{
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingBottom: Math.max(insets.bottom, 12) + 12,
              gap: 12,
            }}
          >
            <View className="self-center w-10 h-1 rounded-full" style={{ backgroundColor: C.outlineVariant }} />
            <Text className="text-[18px] font-bold text-on-surface" accessibilityRole="header">
              Add
            </Text>
            <Option
              icon="plus"
              color={C.primaryBright}
              title="New transaction"
              hint="Fill the form yourself"
              onPress={() => {
                onClose();
                onNewTransaction();
              }}
            />
            <Option
              icon="message-square-text"
              color="#c9c4ff"
              title="Describe with AI"
              hint={'"Lunch with Rony 480, split 2"'}
              onPress={() => openAI("text")}
            />
            <Option
              icon="camera"
              color="#ffb2b7"
              title="Scan receipt"
              hint="Photo or gallery, AI reads it"
              onPress={() => openAI("receipt")}
            />
            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityRole="button"
              className="items-center justify-center rounded-[14px]"
              style={{ minHeight: 48 }}
            >
              <Text className="text-[14px] font-semibold text-on-surface-variant">Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <AIAssistantSheet
        visible={aiOpen}
        onClose={() => setAiOpen(false)}
        onUseDetails={(values, image, promptId) => {
          // Park the parsed values in the shared AI-prefill bridge; Add picks
          // them up (see add.tsx useEffect).
          setAIPrefill({ values, image, promptId });
          setAiOpen(false);
          router.push("/add");
        }}
        onCreated={() => {
          setAiOpen(false);
          apolloClient.refetchQueries({ include: "active" });
        }}
        initialTab={aiTab}
      />
    </>
  );
}
