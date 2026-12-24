import * as ImagePicker from "expo-image-picker";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DynamicIcon } from "../Icon";
import { showAlert } from "../ui/AlertDialog";
import { useColors } from "../../theme/colors";
import { MentionInput, mentionsToPlain } from "../mentions/MentionInput";
import { ModalKeyboardView } from "../ui/ModalKeyboardView";
import { useConfirmSms, useRefineSms, type PendingSms } from "../../services/gql/sms/sms.service";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { TransactionPreviewCard } from "../transaction/TransactionPreviewCard";
import { canQuickConfirm, toPreview, useSmsLookups } from "./preview";
import { useAuth } from "../../context/AuthContext";

const AI_GRADIENT = ["#7c3aed", "#db2777", "#f59e0b"] as const;

type Picked = { uri: string; base64: string; mimeType: string };

/**
 * "Edit with AI" for a pending bank SMS: add details and/or a receipt image and the AI
 * re-reads the SMS with them, or just try again. The suggestion is updated, not added.
 * With `sms`, the sheet then shows the result like text-to-transaction does, to Add it
 * straight away or open it for editing; closing keeps it pending.
 */
export function SmsRefineSheet({
  smsId,
  sms,
  visible,
  onClose,
  onDone,
  onEdit,
  onAdded,
}: {
  smsId: string;
  /** The SMS as the screen shows it (kept current by the refetch); enables the result step. */
  sms?: PendingSms;
  visible: boolean;
  onClose: () => void;
  /** Called after the suggestion has been updated. */
  onDone?: () => void;
  /** "Edit" on the result; defaults to opening the SMS review screen. */
  onEdit?: () => void;
  /** After "Add" on the result confirmed it. */
  onAdded?: () => void;
}) {
  const C = useColors();
  const insets = useSafeAreaInsets();
  const { refineSms, loading } = useRefineSms();
  const [text, setText] = useState("");
  const [image, setImage] = useState<Picked | null>(null);
  const [running, setRunning] = useState<"apply" | "retry" | null>(null);
  const [lastMode, setLastMode] = useState<"apply" | "retry" | null>(null);
  const [adding, setAdding] = useState(false);
  const { confirmSms } = useConfirmSms();
  const showResult = !!sms && !!lastMode;

  const reset = () => {
    setText("");
    setImage(null);
    setRunning(null);
    setLastMode(null);
  };
  const close = () => {
    if (loading || adding) return;
    reset();
    onClose();
  };

  const pick = async (source: "camera" | "library") => {
    const perm =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert({
        title: "Permission required",
        message: source === "camera" ? "Allow camera access to take a photo." : "Allow photo access to pick an image.",
      });
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.85, base64: true };
    const res =
      source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    const a = res.assets[0];
    if (!a.base64) {
      showAlert({ title: "Error", message: "Could not read the image." });
      return;
    }
    setImage({ uri: a.uri, base64: a.base64, mimeType: a.mimeType ?? "image/jpeg" });
  };

  const run = async (mode: "apply" | "retry") => {
    setRunning(mode);
    try {
      await refineSms(smsId, mode === "apply" ? { text: text.trim(), image: image ?? undefined } : {});
      setRunning(null);
      onDone?.();
      if (sms) {
        setLastMode(mode);
      } else {
        reset();
        onClose();
      }
    } catch (err: any) {
      setRunning(null);
      showAlert({ title: "AI couldn't update it", message: err?.message ?? "Something went wrong." });
    }
  };

  const canApply = !!mentionsToPlain(text).trim() || !!image;

  const add = async () => {
    if (!sms) return;
    setAdding(true);
    try {
      await confirmSms(sms.id);
      setAdding(false);
      reset();
      onClose();
      onAdded?.();
    } catch (err: any) {
      setAdding(false);
      showAlert({ title: "Could not add it", message: err?.message ?? "Something went wrong." });
    }
  };

  const edit = () => {
    reset();
    onClose();
    if (onEdit) onEdit();
    else if (sms) router.push(`/sms/${sms.id}`);
  };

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
            <DynamicIcon name="sparkles" size={18} color={C.primary} />
            <Text className="text-[17px] font-bold text-on-surface flex-1">
              {showResult ? "AI suggestion" : "Edit with AI"}
            </Text>
            <TouchableOpacity onPress={close} disabled={loading || adding} accessibilityLabel="Close">
              <DynamicIcon name="x" size={20} color={C.onSurfaceVariant} />
            </TouchableOpacity>
          </View>
          {showResult && sms ? (
            <SmsRefineResult
              sms={sms}
              analyzing={loading}
              adding={adding}
              onReanalyze={() => lastMode && run(lastMode)}
              onAdd={add}
              onEdit={edit}
            />
          ) : (
            <>
              <Text className="text-[13px] text-on-surface-variant">
                Add what the SMS doesn't say, or a receipt. The AI reads them with the SMS; the amount and time stay as
                the bank sent them.
              </Text>

              <MentionInput
                value={text}
                onChange={setText}
                placeholder="e.g. team lunch, split with @Rony"
                maxLength={1000}
                editable={!loading}
                minHeight={80}
                maxHeight={180}
              />

              {image ? (
                <View className="flex-row items-center gap-3">
                  <Image source={{ uri: image.uri }} style={{ width: 56, height: 56, borderRadius: 12 }} />
                  <Text className="flex-1 text-[13px] text-on-surface-variant">Image attached</Text>
                  <TouchableOpacity onPress={() => setImage(null)} disabled={loading} accessibilityLabel="Remove image">
                    <DynamicIcon name="trash-2" size={18} color={C.onSurfaceVariant} />
                  </TouchableOpacity>
                </View>
              ) : (
                <View className="flex-row gap-2">
                  {(["camera", "library"] as const).map((src) => (
                    <TouchableOpacity
                      key={src}
                      onPress={() => pick(src)}
                      disabled={loading}
                      activeOpacity={0.75}
                      className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5"
                      style={{ backgroundColor: `${C.outlineVariant}33` }}
                    >
                      <DynamicIcon name={src === "camera" ? "camera" : "image"} size={15} color={C.onSurfaceVariant} />
                      <Text className="text-[13px] font-semibold text-on-surface-variant">
                        {src === "camera" ? "Take photo" : "Add image"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View className="flex-row gap-2">
                <TouchableOpacity
                  onPress={() => run("retry")}
                  disabled={loading}
                  activeOpacity={0.75}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-3"
                  style={{ backgroundColor: `${C.primary}1f` }}
                >
                  {running === "retry" ? (
                    <ActivityIndicator size="small" color={C.primary} />
                  ) : (
                    <DynamicIcon name="refresh-cw" size={15} color={C.primary} />
                  )}
                  <Text className="text-[14px] font-semibold" style={{ color: C.primary }}>
                    Try again
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => run("apply")}
                  disabled={loading || !canApply}
                  activeOpacity={0.75}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-3"
                  style={{ backgroundColor: C.primaryBright, opacity: canApply ? 1 : 0.5 }}
                >
                  {running === "apply" ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <DynamicIcon name="sparkles" size={15} color="#fff" />
                  )}
                  <Text className="text-[14px] font-semibold" style={{ color: "#fff" }}>
                    Apply
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </ModalKeyboardView>
    </Modal>
  );
}

/** The refined suggestion, as the text-to-transaction result shows one. */
function SmsRefineResult({
  sms,
  analyzing,
  adding,
  onReanalyze,
  onAdd,
  onEdit,
}: {
  sms: PendingSms;
  analyzing: boolean;
  adding: boolean;
  onReanalyze: () => void;
  onAdd: () => void;
  onEdit: () => void;
}) {
  const C = useColors();
  const find = useSmsLookups();
  const ready = canQuickConfirm(sms);
  const missing = !sms.suggestion?.category ? "a category" : !sms.account ? "an account" : null;
  return (
    <>
      <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
        <TransactionPreviewCard data={toPreview(sms, find)} missing={{ category: true, account: true }} />
      </ScrollView>

      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-1.5">
          <DynamicIcon name={ready ? "circle-check" : "circle-alert"} size={16} color={ready ? "#10b981" : "#f59e0b"} />
          <Text className="text-[13px] text-on-surface-variant">
            {ready
              ? "Ready to add"
              : sms.suggestion?.possibleDuplicate
                ? "Might already be in Pika: check it in Edit"
                : missing
                  ? `Needs ${missing}: pick it in Edit`
                  : "Needs a look in Edit"}
          </Text>
        </View>
        <TouchableOpacity
          onPress={onReanalyze}
          disabled={analyzing || adding}
          activeOpacity={0.75}
          className="flex-row items-center gap-1 rounded-[10px] px-2.5 py-1.5"
          style={{ borderWidth: 1, borderColor: C.outlineVariant, opacity: analyzing ? 0.5 : 1 }}
        >
          {analyzing ? (
            <ActivityIndicator size="small" color={C.onSurfaceVariant} style={{ width: 13, height: 13 }} />
          ) : (
            <DynamicIcon name="rotate-ccw" size={13} color={C.onSurfaceVariant} />
          )}
          <Text className="text-[12px] text-on-surface-variant">{analyzing ? "Analyzing…" : "Re-analyze"}</Text>
        </TouchableOpacity>
      </View>

      <View className="flex-row gap-2.5">
        <TouchableOpacity
          onPress={onEdit}
          disabled={adding || analyzing}
          activeOpacity={0.75}
          className="flex-1 items-center rounded-[14px] py-3.5"
          style={{ backgroundColor: C.surfaceMid }}
        >
          <Text className="text-[15px] font-semibold text-on-surface-variant">Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onAdd}
          disabled={!ready || adding || analyzing}
          activeOpacity={0.8}
          style={{ flex: 2, borderRadius: 14, overflow: "hidden", opacity: ready && !analyzing ? 1 : 0.55 }}
        >
          <LinearGradient
            colors={AI_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ paddingVertical: 14, alignItems: "center", flexDirection: "row", justifyContent: "center", gap: 8 }}
          >
            {adding ? <ActivityIndicator size="small" color="#fff" /> : <DynamicIcon name="check" size={16} color="#fff" />}
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#fff" }}>{adding ? "Adding…" : "Add"}</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </>
  );
}

/** Whether AI features are switched on for the app (hides the AI entry points when not). */
export function useAiEnabled(): boolean {
  const { appSettings } = useAuth();
  return appSettings?.ai?.enabled !== false;
}

/** ✨ button that opens {@link SmsRefineSheet} for one SMS; renders nothing when AI is off. */
export function SmsRefineButton({
  smsId,
  sms,
  disabled,
  onDone,
  className = "items-center justify-center rounded-xl px-3 py-2.5",
}: {
  smsId: string;
  /** Pass it to get the result step after the AI runs. */
  sms?: PendingSms;
  disabled?: boolean;
  onDone?: () => void;
  className?: string;
}) {
  const C = useColors();
  const [open, setOpen] = useState(false);
  if (!useAiEnabled()) return null;
  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        disabled={disabled}
        activeOpacity={0.75}
        className={className}
        style={{ backgroundColor: `${C.primary}1f` }}
        accessibilityLabel="Edit with AI"
      >
        <DynamicIcon name="sparkles" size={16} color={C.primary} />
      </TouchableOpacity>
      <SmsRefineSheet smsId={smsId} sms={sms} visible={open} onClose={() => setOpen(false)} onDone={onDone} />
    </>
  );
}

/** "Edit with AI" and "Try again", labelled, for the SMS review screen. */
export function SmsRefineActions({ smsId, onDone }: { smsId: string; onDone?: () => void }) {
  const C = useColors();
  const [open, setOpen] = useState(false);
  const { refineSms, loading } = useRefineSms();
  const enabled = useAiEnabled();
  if (!enabled) return null;

  const retry = async () => {
    try {
      await refineSms(smsId, {});
      onDone?.();
    } catch (err: any) {
      showAlert({ title: "AI couldn't update it", message: err?.message ?? "Something went wrong." });
    }
  };

  const btn = "flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5";
  return (
    <View className="flex-row gap-2">
      <TouchableOpacity onPress={() => setOpen(true)} disabled={loading} activeOpacity={0.75} className={btn} style={{ backgroundColor: `${C.primary}1f` }}>
        <DynamicIcon name="sparkles" size={15} color={C.primary} />
        <Text className="text-[13px] font-semibold" style={{ color: C.primary }}>Edit with AI</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={retry} disabled={loading} activeOpacity={0.75} className={btn} style={{ backgroundColor: `${C.primary}1f` }}>
        {loading ? <ActivityIndicator size="small" color={C.primary} /> : <DynamicIcon name="refresh-cw" size={15} color={C.primary} />}
        <Text className="text-[13px] font-semibold" style={{ color: C.primary }}>Try again</Text>
      </TouchableOpacity>
      {/* No result step here: this screen's form already shows the new suggestion. */}
      <SmsRefineSheet smsId={smsId} visible={open} onClose={() => setOpen(false)} onDone={onDone} />
    </View>
  );
}
