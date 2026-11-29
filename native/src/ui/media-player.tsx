import { useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { Icon } from "./icons";
import { T } from "./kit";
import { useColors } from "./theme";

const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** A voice note: play or pause, and how far along. */
export function Voice({ uri }: { uri: string }) {
  const colors = useColors();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  const toggle = () => {
    if (playing) return player.pause();
    if (status.duration > 0 && status.currentTime >= status.duration - 0.2) void player.seekTo(0);
    player.play();
  };
  const progress = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 190 }}>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? "إيقاف مؤقت" : "تشغيل الرسالة الصوتية"} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
        <Icon name={playing ? "pause" : "play"} size={18} color={colors.accentInk} weight="fill" />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: "hidden" }}>
          <View style={{ width: `${progress * 100}%`, height: 4, backgroundColor: colors.accentText }} />
        </View>
        <T muted style={{ fontSize: 11 }}>{clockOf(playing || status.currentTime > 0 ? status.currentTime : status.duration)}</T>
      </View>
    </View>
  );
}

/** A video: its still until played, then the phone's own player (full screen available). */
export function Video({ uri, poster }: { uri: string; poster?: string | null }) {
  const [started, setStarted] = useState(false);
  const player = useVideoPlayer(started ? uri : null, (p) => {
    if (started) p.play();
  });
  if (!started) {
    return (
      <Pressable onPress={() => setStarted(true)} accessibilityRole="button" accessibilityLabel="تشغيل الفيديو" style={{ width: 220, height: 220, borderRadius: 12, overflow: "hidden", backgroundColor: "#000", alignItems: "center", justifyContent: "center" }}>
        {poster ? <Image source={poster} style={{ position: "absolute", width: 220, height: 220 }} contentFit="cover" /> : null}
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="play" size={26} color="#fff" weight="fill" />
        </View>
      </Pressable>
    );
  }
  return <VideoView player={player} style={{ width: 220, height: 220, borderRadius: 12 }} contentFit="cover" nativeControls fullscreenOptions={{ enable: true }} />;
}
