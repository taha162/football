import type { ReactNode } from "react";
import { Switch, TextInput, View, type TextInputProps } from "react-native";
import { T } from "./kit";
import { fonts, useColors } from "./theme";

/** A labelled part of a form, with an optional hint or error under it. */
export function FormRow({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ gap: 8 }}>
      <T weight="bold">{label}</T>
      {children}
      {error ? <T style={{ color: colors.danger, fontSize: 13 }}>{error}</T> : hint ? <T muted style={{ fontSize: 13 }}>{hint}</T> : null}
    </View>
  );
}

/** The app's text box. */
export function Input({ style, multiline, ...props }: TextInputProps) {
  const colors = useColors();
  return (
    <TextInput
      placeholderTextColor={colors.faint}
      multiline={multiline}
      {...props}
      style={[
        { minHeight: multiline ? 96 : 52, borderRadius: 16, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: 14, paddingVertical: multiline ? 12 : 0, fontFamily: fonts.regular, fontSize: 16, textAlign: "left", textAlignVertical: multiline ? "top" : "center" },
        style,
      ]}
    />
  );
}

/** An on/off line. */
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50 }}>
      <View style={{ flex: 1 }}>
        <T weight="semibold">{label}</T>
        {hint ? <T muted style={{ fontSize: 13 }}>{hint}</T> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: colors.accent, false: colors.line }} thumbColor="#fff" />
    </View>
  );
}
