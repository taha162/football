import { useState, type ReactNode } from "react";
import { Alert, ScrollView, View } from "react-native";
import { errorText, fieldText } from "../lib/errors";
import { st } from "../lib/texts";
import { adminAction } from "../lib/admin";
import { T } from "./kit";
import { PromptSheet } from "./menu";
import { haptic, Tap } from "./motion";
import { useColors } from "./theme";

/** What happened after an action: the site's success wording, or its error. */
export type Say = (tone: "success" | "danger", text: string) => void;

export function useAdminAct(say: Say, after: () => void | Promise<void>) {
  const [busy, setBusy] = useState(false);
  return {
    busy,
    run: async (op: string, input: Record<string, unknown>) => {
      setBusy(true);
      const res = await adminAction(op, input);
      setBusy(false);
      if (res.ok) {
        haptic.success();
        say("success", res.message ? st(`success.${res.message}`) : st("admin.update"));
        await after();
        return true;
      }
      haptic.warning();
      say("danger", res.field ? fieldText(res.field.error) : errorText(res.error));
      return false;
    },
  };
}

/**
 * The site's ConfirmAction: a question first; with a reason, a sheet asks for
 * it (required where the site requires it).
 */
export function useConfirm() {
  const [prompt, setPrompt] = useState<{ title: string; required: boolean; run: (reason: string) => void } | null>(null);
  const ask = (o: { title: string; body?: string; confirm: string; reason?: "required" | "optional"; destructive?: boolean; run: (reason: string) => void }) => {
    if (o.reason) {
      setPrompt({ title: o.title, required: o.reason === "required", run: o.run });
      return;
    }
    Alert.alert(o.title, o.body ?? "", [
      { text: st("messages.cancel"), style: "cancel" },
      { text: o.confirm, style: o.destructive === false ? "default" : "destructive", onPress: () => o.run("") },
    ]);
  };
  const sheet = prompt ? (
    <PromptSheet
      title={prompt.title}
      label={st("admin.reason")}
      maxLength={1000}
      saveLabel={prompt.title}
      onClose={() => setPrompt(null)}
      onSave={(reason) => {
        if (prompt.required && !reason) {
          Alert.alert(st("admin.reason"), fieldText("required"));
          return;
        }
        prompt.run(reason);
      }}
    />
  ) : null;
  return { ask, sheet };
}

/** A row of choices that scrolls sideways (statuses, kinds). */
export function Chips<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const colors = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Tap
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}
          >
            <T weight="semibold" style={{ color: on ? colors.bg : colors.ink, fontSize: 14 }}>{o.label}</T>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

/** A label and its value, on one line. */
export function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 4 }}>
      <T muted style={{ fontSize: 14 }}>{label}</T>
      <View style={{ flexShrink: 1, alignItems: "flex-end" }}>{typeof children === "string" || typeof children === "number" ? <T weight="semibold">{children}</T> : children}</View>
    </View>
  );
}

/** Data the site shows as code (a report's snapshot, an audit entry's details). */
export function Code({ value }: { value: unknown }) {
  const colors = useColors();
  return (
    <ScrollView style={{ maxHeight: 160, borderRadius: 12, backgroundColor: colors.surface2 }} contentContainerStyle={{ padding: 10 }} nestedScrollEnabled>
      <T muted selectable style={{ fontSize: 12, fontFamily: "monospace", textAlign: "left", writingDirection: "ltr" }}>{JSON.stringify(value, null, 2)}</T>
    </ScrollView>
  );
}
