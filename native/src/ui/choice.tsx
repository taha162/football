import { View } from "react-native";
import { T } from "./kit";
import { Tap } from "./motion";
import { Select, type Option } from "./select";
import { useColors } from "./theme";

/**
 * Picking one (radio) or several (checkbox): a few options are chips in
 * view; more than six open the app's drop-down sheet (Select).
 */
export function Choice<V extends string>({
  options,
  value,
  onChange,
  multiple,
  title,
}: {
  options: Option<V>[];
  value: V[] | V | null;
  onChange: (next: V[] | V) => void;
  multiple?: boolean;
  /** The sheet's title when the options are many. */
  title?: string;
}) {
  const colors = useColors();
  if (options.length > 6) return <Select options={options} value={value} onChange={onChange} multiple={multiple} title={title} />;
  const chosen = (v: V) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole={multiple ? undefined : "radiogroup"}>
      {options.map((o) => {
        const on = chosen(o.value);
        return (
          <Tap
            key={o.value}
            accessibilityRole={multiple ? "checkbox" : "radio"}
            accessibilityState={{ checked: on }}
            onPress={() => {
              if (!multiple) return onChange(o.value);
              const list = Array.isArray(value) ? value : [];
              onChange(on ? list.filter((x) => x !== o.value) : [...list, o.value]);
            }}
            style={{ borderRadius: 14, borderWidth: 1, borderColor: on ? colors.accentText : colors.line, backgroundColor: on ? `${colors.accent}33` : colors.surface, paddingHorizontal: 14, paddingVertical: 9 }}
          >
            <T weight={on ? "bold" : "semibold"}>{o.label}</T>
          </Tap>
        );
      })}
    </View>
  );
}
