import { useEffect, useState } from "react";
import { Modal, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCall, type CallView } from "../lib/calls";
import { st } from "../lib/texts";
import { Icon, type IconName } from "./icons";
import { Avatar, T } from "./kit";
import { haptic, Tap, useBreathing } from "./motion";
import { fonts } from "./theme";

const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function useElapsed(since: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.round((now - since) / 1000)) : 0;
}

function statusOf(v: CallView, elapsed: number): string {
  // The synced text points to «the browser»; on the phone the microphone is enabled in the phone's settings.
  if (v.phase === "ended" && v.note === "micDenied") return "لم يُسمح باستخدام الميكروفون. فعّله من إعدادات هاتفك ثم أعد الاتصال.";
  if (v.phase === "ended") return v.note ? `${st(`calls.note.${v.note}`)}${v.durationAtEnd ? ` · ${clockOf(v.durationAtEnd)}` : ""}` : st("calls.note.ended");
  if (v.phase === "incoming") return st("calls.incoming");
  if (v.phase === "outgoing") return v.ringing ? st("calls.ringing") : st("calls.calling");
  if (v.phase === "connecting") return st("calls.connecting");
  if (v.reconnecting) return st("calls.reconnecting");
  return clockOf(elapsed);
}

function Round({ icon, label, onPress, tone, on }: { icon: IconName; label: string; onPress: () => void; tone?: "danger" | "go"; on?: boolean }) {
  const bg = tone === "danger" ? "#e5484d" : tone === "go" ? "#baff1b" : on ? "#f4f7f1" : "rgba(255,255,255,0.14)";
  const ink = tone === "go" || on ? "#0a0e0b" : "#ffffff";
  return (
    <View style={{ alignItems: "center", gap: 8, width: 84 }}>
      <Tap onPress={onPress} feedback="press" accessibilityRole="button" accessibilityLabel={label} accessibilityState={on != null ? { selected: on } : undefined} style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={28} color={ink} weight="fill" />
      </Tap>
      <T style={{ color: "rgba(255,255,255,0.8)", fontSize: 12, textAlign: "center" }}>{label}</T>
    </View>
  );
}

/**
 * The call, over every screen: who, how it stands (ringing, connecting, the
 * time talking), and its buttons. It can be made small to keep using the app
 * while talking; a bar at the top brings it back.
 */
export function CallScreen() {
  const { view: v, engine } = useCall();
  const insets = useSafeAreaInsets();
  const elapsed = useElapsed(v.phase === "active" ? v.connectedAt : null);
  const pulse = useBreathing(0.35, 1, 1100);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 1 - pulse.value * 0.7, transform: [{ scale: 1 + pulse.value * 0.35 }] }));
  useEffect(() => {
    if (v.phase === "active") haptic.success();
  }, [v.phase]);
  if (v.phase === "idle") return null;
  const name = v.peer?.name || st("calls.someone");
  const status = statusOf(v, elapsed);

  if (v.minimized && v.phase !== "ended") {
    return (
      <View pointerEvents="box-none" style={{ position: "absolute", top: insets.top + 6, left: 12, right: 12, zIndex: 50 }}>
        <Tap onPress={() => engine.setMinimized(false)} accessibilityRole="button" accessibilityLabel={st("calls.expand")} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 999, backgroundColor: "#0f3d24", paddingHorizontal: 14, paddingVertical: 10, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, elevation: 8 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#baff1b" }} />
          <T weight="bold" style={{ color: "#fff", flex: 1 }} numberOfLines={1}>{st("calls.inCall")} · {name}</T>
          <T style={{ color: "#baff1b", fontFamily: fonts.score, fontSize: 17 }}>{status}</T>
          <Tap onPress={engine.hangUp} accessibilityRole="button" accessibilityLabel={st("calls.hangUp")} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: "#e5484d", alignItems: "center", justifyContent: "center" }}>
            <Icon name="hangUp" size={18} color="#fff" weight="fill" />
          </Tap>
        </Tap>
      </View>
    );
  }

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => (v.phase === "ended" ? engine.dismiss() : engine.setMinimized(true))}>
      <View style={{ flex: 1, backgroundColor: "#0b2417", paddingTop: insets.top + 16, paddingBottom: insets.bottom + 28, paddingHorizontal: 24 }}>
        {/* The pitch under the call: its halfway line and centre circle. */}
        <View pointerEvents="none" style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 2, backgroundColor: "rgba(255,255,255,0.06)" }} />
        <View pointerEvents="none" style={{ position: "absolute", top: "50%", alignSelf: "center", width: 260, height: 260, marginTop: -130, borderRadius: 130, borderWidth: 2, borderColor: "rgba(255,255,255,0.06)" }} />
        <View style={{ flexDirection: "row", justifyContent: "flex-start" }}>
          {v.phase !== "ended" && v.phase !== "incoming" ? (
            <Tap onPress={() => engine.setMinimized(true)} accessibilityRole="button" accessibilityLabel={st("calls.minimize")} hitSlop={10} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" }}>
              <Icon name="minimize" size={22} color="#fff" />
            </Tap>
          ) : null}
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 18 }}>
          <View style={{ alignItems: "center", justifyContent: "center" }}>
            {v.phase === "incoming" || v.phase === "outgoing" ? (
              <Animated.View style={[{ position: "absolute", width: 150, height: 150, borderRadius: 75, borderWidth: 2, borderColor: "#baff1b" }, ringStyle]} />
            ) : null}
            <Avatar uri={v.peer?.avatarUrl ?? null} name={name} size={128} />
          </View>
          <T weight="bold" style={{ color: "#fff", fontSize: 28, textAlign: "center" }} numberOfLines={2}>{name}</T>
          <T accessibilityLiveRegion="polite" style={{ color: v.phase === "active" && !v.reconnecting ? "#baff1b" : "rgba(255,255,255,0.75)", fontSize: v.phase === "active" ? 30 : 16, fontFamily: v.phase === "active" ? fonts.score : fonts.regular, textAlign: "center" }}>{status}</T>
        </View>
        {v.phase === "incoming" ? (
          <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
            <Round icon="hangUp" label={st("calls.decline")} tone="danger" onPress={engine.decline} />
            <Round icon="call" label={st("calls.accept")} tone="go" onPress={engine.accept} />
          </View>
        ) : v.phase === "ended" ? (
          <View style={{ alignItems: "center" }}>
            <Round icon="close" label={st("calls.close")} onPress={engine.dismiss} />
          </View>
        ) : (
          <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
            <Round icon={v.muted ? "micOff" : "mic"} label={v.muted ? st("calls.unmute") : st("calls.mute")} on={v.muted} onPress={engine.toggleMute} />
            <Round icon="hangUp" label={st("calls.hangUp")} tone="danger" onPress={engine.hangUp} />
            <Round icon={v.speaker ? "speaker" : "earpiece"} label={v.speaker ? st("calls.speaker") : st("calls.earpiece")} on={v.speaker} onPress={engine.toggleSpeaker} />
          </View>
        )}
      </View>
    </Modal>
  );
}

/** The call button in a direct conversation and on a player's page. */
export function CallButton({ conversationId, peer }: { conversationId: string | null; peer: { id: string; name: string; avatarUrl: string | null } }) {
  const { view, engine } = useCall();
  const busy = view.phase !== "idle" && view.phase !== "ended";
  return (
    <Tap onPress={() => void engine.start(conversationId, peer)} disabled={busy} accessibilityRole="button" accessibilityLabel={`${st("calls.call")} ${peer.name}`} hitSlop={8}>
      <Icon name="call" size={24} weight="duotone" />
    </Tap>
  );
}
