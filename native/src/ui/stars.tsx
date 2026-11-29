import { View } from "react-native";
import { Icon } from "./icons";
import { T } from "./kit";
import { haptic, Tap } from "./motion";
import { useColors } from "./theme";

/** A rating from 1 to 5: five stars that pop as they fill. */
export function Stars({ label, value, onChange, size = 34 }: { label: string; value: number; onChange: (n: number) => void; size?: number }) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min: 1, max: 5, now: value || undefined }}>
      <T weight="semibold">{label}</T>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Tap
            key={n}
            depth={0.8}
            feedback="none"
            onPress={() => {
              haptic.tap();
              onChange(n);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${n} من 5`}
            hitSlop={4}
          >
            <Icon name="star" size={size} color={n <= value ? "#f5b301" : colors.lineStrong} weight={n <= value ? "fill" : "regular"} />
          </Tap>
        ))}
      </View>
    </View>
  );
}
