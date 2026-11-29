import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Dimensions, Keyboard, Modal, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { Icon } from "./icons";
import { T } from "./kit";
import { haptic, SPRING, Tap } from "./motion";
import { fonts, useColors } from "./theme";

export interface Option<V extends string> {
  value: V;
  label: string;
  /** A second line under the label. */
  hint?: string;
}

const HEIGHT = Dimensions.get("window").height;

/**
 * The app's own drop-down: a field showing the choice, and a sheet that rises
 * from the bottom with the options (and a search when there are many). Pull
 * it down or tap outside to close. One or several choices.
 */
export function Select<V extends string>({
  options,
  value,
  onChange,
  multiple,
  title = "اختر",
  placeholder = "اختر",
}: {
  options: Option<V>[];
  value: V[] | V | null;
  onChange: (next: V[] | V) => void;
  multiple?: boolean;
  title?: string;
  placeholder?: string;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const picked = options.filter((o) => (Array.isArray(value) ? value.includes(o.value) : value === o.value));
  const summary = picked.length === 0 ? placeholder : picked.length <= 2 ? picked.map((o) => o.label).join("، ") : `${picked[0].label} و${picked.length - 1} غيرها`;
  return (
    <>
      <Tap
        onPress={() => setOpen(true)}
        depth={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${summary}`}
        style={{ minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: open ? colors.accentText : colors.lineStrong, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10 }}
      >
        <T weight="semibold" style={{ flex: 1, color: picked.length ? colors.ink : colors.faint, fontSize: 16 }} numberOfLines={1}>
          {summary}
        </T>
        <Icon name="down" size={18} color={colors.muted} weight="bold" />
      </Tap>
      {open ? <Sheet title={title} options={options} value={value} multiple={multiple} onChange={onChange} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * A sheet that rises from the bottom of the screen over a dimmed page: pull
 * it down or tap outside to close. `close` (given to children) closes it the
 * same way, animated.
 */
/** The keyboard's height now (0 when hidden), so a sheet with a field can sit above it. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

export function BottomSheet({ title, onClose, action, header, children }: { title: string; onClose: () => void; action?: { label: string; onPress?: () => void }; header?: ReactNode; children: (close: () => void) => ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const y = useSharedValue(HEIGHT);
  const shade = useSharedValue(0);

  useEffect(() => {
    y.value = withSpring(0, { ...SPRING, damping: 22 });
    shade.value = withTiming(1, { duration: 220 });
  }, [y, shade]);

  const close = () => {
    shade.value = withTiming(0, { duration: 200 });
    y.value = withTiming(HEIGHT * 0.7, { duration: 230, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) runOnJS(onClose)();
    });
  };

  // Pulled down far or fast enough, it closes; otherwise it springs back.
  const drag = Gesture.Pan()
    .onUpdate((e) => {
      y.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 120 || e.velocityY > 900) {
        shade.value = withTiming(0, { duration: 200 });
        y.value = withTiming(HEIGHT * 0.7, { duration: 200 }, (done) => {
          if (done) runOnJS(onClose)();
        });
      } else y.value = withSpring(0, SPRING);
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: shade.value }));

  return (
    <Modal transparent visible animationType="none" onRequestClose={close} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={[{ position: "absolute", inset: 0, backgroundColor: "rgba(5,10,7,0.5)" }, shadeStyle]}>
          <Pressable style={{ flex: 1 }} onPress={close} accessibilityRole="button" accessibilityLabel="إغلاق" />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            // Rises above the keyboard when a field in the sheet is being typed in.
            { position: "absolute", left: 0, right: 0, bottom: keyboard, maxHeight: HEIGHT * 0.86 - keyboard, backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: keyboard ? 12 : insets.bottom + 12, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 30, elevation: 24 },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={drag}>
            <View style={{ paddingTop: 10, paddingBottom: 6, paddingHorizontal: 20, gap: 12 }}>
              <View style={{ alignSelf: "center", width: 42, height: 5, borderRadius: 3, backgroundColor: colors.lineStrong }} />
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <T weight="bold" style={{ fontSize: 20, flex: 1 }} accessibilityRole="header">{title}</T>
                {action ? (
                  <Tap onPress={() => (action.onPress ? action.onPress() : close())} style={{ backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 }} accessibilityRole="button">
                    <T weight="bold" style={{ color: colors.accentInk }}>{action.label}</T>
                  </Tap>
                ) : null}
              </View>
              {header}
            </View>
          </GestureDetector>
          {children(close)}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function Sheet<V extends string>({ title, options, value, multiple, onChange, onClose }: { title: string; options: Option<V>[]; value: V[] | V | null; multiple?: boolean; onChange: (next: V[] | V) => void; onClose: () => void }) {
  const colors = useColors();
  const [query, setQuery] = useState("");
  const searchable = options.length > 8;
  const shown = useMemo(() => {
    const q = query.trim();
    return q ? options.filter((o) => o.label.includes(q) || o.hint?.includes(q)) : options;
  }, [options, query]);
  const chosen = (v: V) => (Array.isArray(value) ? value.includes(v) : value === v);

  return (
    <BottomSheet
      title={title}
      onClose={onClose}
      action={multiple ? { label: "تم" } : undefined}
      header={
        searchable ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 12 }}>
            <Icon name="search" size={18} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="ابحث"
              placeholderTextColor={colors.faint}
              accessibilityLabel="ابحث في الخيارات"
              style={{ flex: 1, minHeight: 44, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
            />
          </View>
        ) : null
      }
    >
      {(close) => (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled" accessibilityRole={multiple ? undefined : "radiogroup"}>
          {shown.map((o) => {
            const on = chosen(o.value);
            return (
              <Tap
                key={o.value}
                onPress={() => {
                  haptic.tap();
                  if (!multiple) {
                    onChange(o.value);
                    close();
                    return;
                  }
                  const list = Array.isArray(value) ? value : [];
                  onChange(on ? list.filter((x) => x !== o.value) : [...list, o.value]);
                }}
                feedback="none"
                depth={0.98}
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked: on }}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingHorizontal: 12, borderRadius: 16, backgroundColor: on ? `${colors.accent}26` : "transparent" }}
              >
                <View style={{ flex: 1 }}>
                  <T weight={on ? "bold" : "semibold"} style={{ fontSize: 16 }}>{o.label}</T>
                  {o.hint ? <T muted style={{ fontSize: 13 }}>{o.hint}</T> : null}
                </View>
                <View style={{ width: 26, height: 26, borderRadius: multiple ? 8 : 13, borderWidth: on ? 0 : 1.5, borderColor: colors.lineStrong, backgroundColor: on ? colors.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
                  {on ? <Icon name="check" size={16} color={colors.accentInk} weight="bold" /> : null}
                </View>
              </Tap>
            );
          })}
          {shown.length === 0 ? <T muted style={{ textAlign: "center", padding: 24 }}>لا نتائج.</T> : null}
        </ScrollView>
      )}
    </BottomSheet>
  );
}
