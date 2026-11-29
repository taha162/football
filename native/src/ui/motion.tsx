import { useEffect, type ReactNode } from "react";
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";

/**
 * The app's motion, in one place: things arrive like players running onto
 * the pitch (a short rise, one after another), presses give under the finger
 * and spring back, and the phone answers with a light tap. Everything follows
 * the phone's "reduce motion" setting.
 */

export const SPRING = { damping: 18, stiffness: 220, mass: 0.9 } as const;
const STEP = 55;

/** A light tap on the phone (none in the browser preview). */
export const haptic = {
  tap: () => Platform.OS !== "web" && void Haptics.selectionAsync().catch(() => undefined),
  press: () => Platform.OS !== "web" && void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  success: () => Platform.OS !== "web" && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => Platform.OS !== "web" && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
};

/** Rises into place, `index` places after the first (a list arriving one by one). */
export function Rise({ index = 0, children, style, from = "below" }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle>; from?: "below" | "above" | "fade" }) {
  const base = from === "above" ? FadeInUp : from === "fade" ? FadeIn : FadeInDown;
  const entering = base
    .springify()
    .damping(SPRING.damping)
    .stiffness(SPRING.stiffness)
    .delay(Math.min(index, 10) * STEP)
    .reduceMotion(ReduceMotion.System);
  return (
    <Animated.View entering={entering} layout={LinearTransition.springify().damping(20)} style={style}>
      {children}
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Anything pressable: it sinks a little under the finger and springs back,
 * with a light tap on the phone. `depth` is how far it sinks (cards less than
 * buttons).
 */
export function Tap({
  children,
  style,
  depth = 0.97,
  feedback = "tap",
  onPress,
  disabled,
  ...props
}: Omit<PressableProps, "style" | "children"> & { children: ReactNode; style?: StyleProp<ViewStyle>; depth?: number; feedback?: keyof typeof haptic | "none" }) {
  const scale = useSharedValue(1);
  const reduced = useReducedMotion();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(e) => {
        if (!reduced) scale.value = withSpring(depth, SPRING);
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, SPRING);
        props.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (feedback !== "none") haptic[feedback]();
        onPress?.(e);
      }}
      style={[animated, style, disabled && { opacity: 0.5 }]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** A soft glow that breathes (the floodlights over a match about to start). */
export function useBreathing(min = 0.55, max = 1, ms = 2400) {
  const reduced = useReducedMotion();
  const v = useSharedValue(max);
  useEffect(() => {
    if (reduced) return;
    v.value = withRepeat(withSequence(withTiming(min, { duration: ms, easing: Easing.inOut(Easing.quad) }), withTiming(max, { duration: ms, easing: Easing.inOut(Easing.quad) })), -1, false);
  }, [reduced, v, min, max, ms]);
  return v;
}

/** A sweep from one side to the other, again and again (light crossing the pitch). */
export function useSweep(ms = 5200, pause = 1800) {
  const reduced = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    v.value = withRepeat(withSequence(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.cubic) }), withDelay(pause, withTiming(0, { duration: 0 }))), -1, false);
  }, [reduced, v, ms, pause]);
  return v;
}

export { Animated };
