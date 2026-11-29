import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { publicUrl } from "../lib/supabase";
import { st } from "../lib/texts";
import { Icon } from "./icons";
import { Avatar, T } from "./kit";
import { haptic, Tap } from "./motion";
import { fonts, useColors } from "./theme";

export interface Friend {
  user_id: string;
  display_name: string;
  username: string;
  avatar_path: string | null;
}

/** Choosing friends, with a search: a tick on each one chosen. */
export function FriendPicker({ friends, picked, onChange }: { friends: Friend[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const colors = useColors();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? friends.filter((f) => f.display_name.toLowerCase().includes(s) || f.username?.toLowerCase().includes(s)) : friends;
  }, [friends, q]);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.line }}>
        <Icon name="search" size={18} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={st("groups.search")} placeholderTextColor={colors.faint} accessibilityLabel={st("groups.search")} style={{ flex: 1, minHeight: 46, color: colors.ink, fontFamily: fonts.regular, fontSize: 15, textAlign: "left" }} />
      </View>
      <T muted style={{ fontSize: 13 }}>{st("groups.selected", { count: picked.length })}</T>
      {shown.length === 0 ? <T muted>{st("groups.noMatch")}</T> : null}
      <View style={{ backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
        {shown.map((f, i) => {
          const on = picked.includes(f.user_id);
          return (
            <Tap
              key={f.user_id}
              feedback="none"
              depth={0.99}
              onPress={() => {
                haptic.tap();
                onChange(on ? picked.filter((x) => x !== f.user_id) : [...picked, f.user_id]);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line, backgroundColor: on ? `${colors.accent}1c` : "transparent" }}
            >
              <Avatar uri={publicUrl("avatars", f.avatar_path)} name={f.display_name} size={40} />
              <View style={{ flex: 1 }}>
                <T weight="semibold">{f.display_name}</T>
                {f.username ? <T muted style={{ fontSize: 12 }}>@{f.username}</T> : null}
              </View>
              <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: on ? 0 : 1.5, borderColor: colors.lineStrong, backgroundColor: on ? colors.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
                {on ? <Icon name="check" size={15} color={colors.accentInk} weight="bold" /> : null}
              </View>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}
