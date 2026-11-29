import { useEffect } from "react";
import { Dimensions, Modal, View } from "react-native";
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { Icon } from "./icons";
import { T } from "./kit";
import { haptic } from "./motion";
import { useColors } from "./theme";

const { width, height } = Dimensions.get("window");
const SPARKS = 14;

function Spark({ i, color }: { i: number; color: string }) {
  const t = useSharedValue(0);
  const angle = (i / SPARKS) * Math.PI * 2;
  const reach = 120 + (i % 3) * 40;
  useEffect(() => {
    t.value = withDelay(120, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [{ translateX: Math.cos(angle) * reach * t.value }, { translateY: Math.sin(angle) * reach * t.value }, { scale: 1 - t.value * 0.5 }],
  }));
  return <Animated.View style={[{ position: "absolute", width: i % 2 ? 10 : 7, height: i % 2 ? 10 : 7, borderRadius: 5, backgroundColor: color }, style]} />;
}

/**
 * The moment a member is in: a lime burst from the middle of the screen, a
 * ball that bounces in, sparks flying out, the site's words, and a tap on
 * the phone; then it fades by itself. Quiet with "reduce motion".
 */
export function Celebrate({ title, body, onDone }: { title: string; body?: string; onDone: () => void }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const burst = useSharedValue(0);
  const ball = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    haptic.success();
    burst.value = withTiming(1, { duration: reduced ? 0 : 520, easing: Easing.out(Easing.exp) });
    ball.value = reduced ? 1 : withSequence(withDelay(120, withSpring(1, { damping: 7, stiffness: 180 })));
    fade.value = withDelay(1700, withTiming(0, { duration: 350 }, (done) => {
      if (done) runOnJS(onDone)();
    }));
  }, [burst, ball, fade, reduced, onDone]);

  const size = Math.hypot(width, height) * 2;
  const burstStyle = useAnimatedStyle(() => ({ transform: [{ scale: burst.value }], opacity: 0.96 }));
  const ballStyle = useAnimatedStyle(() => ({ transform: [{ scale: ball.value }, { rotate: `${(1 - ball.value) * -180}deg` }] }));
  const all = useAnimatedStyle(() => ({ opacity: fade.value }));

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onDone}>
      <Animated.View style={[{ flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" }, all]} accessibilityLiveRegion="assertive" accessibilityLabel={`${title} ${body ?? ""}`}>
        <Animated.View style={[{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: "#0b2415" }, burstStyle]} />
        {!reduced ? Array.from({ length: SPARKS }, (_, i) => <Spark key={i} i={i} color={i % 3 ? colors.accent : "#ffffff"} />) : null}
        <Animated.View style={[{ width: 120, height: 120, borderRadius: 60, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }, ballStyle]}>
          <Icon name="match" size={74} color="#0b2415" weight="fill" />
        </Animated.View>
        <View style={{ marginTop: 28, paddingHorizontal: 32, gap: 6, alignItems: "center" }}>
          <T weight="bold" style={{ color: "#fff", fontSize: 28, lineHeight: 42, textAlign: "center" }}>{title}</T>
          {body ? <T style={{ color: "rgba(255,255,255,0.8)", fontSize: 16, textAlign: "center" }}>{body}</T> : null}
        </View>
      </Animated.View>
    </Modal>
  );
}
