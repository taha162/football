import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { Link, type Href } from "expo-router";
import { Tap } from "./motion";

/**
 * A card that opens a page. On iPhone (iOS 18 and later) the page grows out
 * of the card and shrinks back into it when closed, or when swiped down;
 * elsewhere the page slides in as usual. The card gives under the finger.
 */
export function ZoomLink({ href, label, children, style, depth = 0.97 }: { href: Href; label: string; children: ReactNode; style?: StyleProp<ViewStyle>; depth?: number }) {
  return (
    <Link href={href} asChild>
      <Tap depth={depth} accessibilityRole="button" accessibilityLabel={label} style={style}>
        <Link.AppleZoom>
          <View>{children}</View>
        </Link.AppleZoom>
      </Tap>
    </Link>
  );
}
