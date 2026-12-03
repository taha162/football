import { useEffect, useState } from "react";
import { Dimensions, Modal, Pressable, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "./icons";
import { T } from "./kit";
import { Tap } from "./motion";

const CLOSE_LABEL = "إغلاق";

/**
 * A picture opened to full screen (what a tap on a chat picture, a venue cover
 * or an avatar does). The background is black, one "×" closes it, and a tap
 * anywhere closes it too.
 */
export function ImageViewer({ uri, onClose }: { uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = Dimensions.get("window");
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" }} accessibilityRole="button" accessibilityLabel={CLOSE_LABEL}>
        <Image source={uri} style={{ width, height: height - insets.top - insets.bottom - 40 }} contentFit="contain" />
        <Tap onPress={onClose} accessibilityRole="button" accessibilityLabel={CLOSE_LABEL} hitSlop={10} style={{ position: "absolute", top: insets.top + 8, right: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="close" size={22} color="#fff" />
        </Tap>
      </Pressable>
    </Modal>
  );
}

/**
 * The small one-image global "lightbox": any picture tapped anywhere in the
 * app that calls `openImage(url)` opens here. One viewer at a time.
 */
let setter: ((uri: string | null) => void) | null = null;
export const openImage = (uri: string | null | undefined) => {
  if (uri && setter) setter(uri);
};
export function ImageViewerHost() {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    setter = setUri;
    return () => {
      setter = null;
    };
  }, []);
  if (!uri) return <View />;
  return <ImageViewer uri={uri} onClose={() => setUri(null)} />;
}
