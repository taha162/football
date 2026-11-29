import { useState } from "react";
import { TextInput, View } from "react-native";
import { Icon, type IconName } from "./icons";
import { T } from "./kit";
import { Tap } from "./motion";
import { BottomSheet } from "./select";
import { fonts, useColors } from "./theme";

export interface MenuItem {
  icon: IconName;
  label: string;
  hint?: string;
  tone?: "danger";
  onPress: () => void;
}

/** A list of actions in a sheet from the bottom (what a long press opens). */
export function Menu({ title, items, onClose }: { title: string; items: MenuItem[]; onClose: () => void }) {
  const colors = useColors();
  return (
    <BottomSheet title={title} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
          {items.map((item) => {
            const tint = item.tone === "danger" ? colors.danger : colors.ink;
            return (
              <Tap
                key={item.label}
                onPress={() => {
                  close();
                  // After the sheet has gone, so a confirmation can open in its place.
                  setTimeout(item.onPress, 260);
                }}
                depth={0.98}
                accessibilityRole="button"
                style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingHorizontal: 12, borderRadius: 16 }}
              >
                <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: item.tone === "danger" ? `${colors.danger}18` : colors.surface2, alignItems: "center", justifyContent: "center" }}>
                  <Icon name={item.icon} size={21} color={tint} weight="duotone" />
                </View>
                <View style={{ flex: 1 }}>
                  <T weight="semibold" style={{ color: tint, fontSize: 16 }}>{item.label}</T>
                  {item.hint ? <T muted style={{ fontSize: 13 }}>{item.hint}</T> : null}
                </View>
              </Tap>
            );
          })}
        </View>
      )}
    </BottomSheet>
  );
}

/** A sheet asking for one line of text (a nickname, a reason). */
export function PromptSheet({ title, label, hint, initial = "", maxLength = 40, saveLabel = "حفظ", onSave, onClose }: { title: string; label: string; hint?: string; initial?: string; maxLength?: number; saveLabel?: string; onSave: (value: string) => void; onClose: () => void }) {
  const colors = useColors();
  const [value, setValue] = useState(initial);
  return (
    <BottomSheet title={title} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8 }}>
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            maxLength={maxLength}
            accessibilityLabel={label}
            placeholder={label}
            placeholderTextColor={colors.faint}
            style={{ minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
          />
          {hint ? <T muted style={{ fontSize: 13 }}>{hint}</T> : null}
          <Tap
            onPress={() => {
              onSave(value.trim());
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{saveLabel}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}
