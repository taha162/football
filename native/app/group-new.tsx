import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { dbCode, errorText } from "../src/lib/errors";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { EmptyState } from "../src/ui/bits";
import { FormRow, Input } from "../src/ui/form";
import { FriendPicker, type Friend } from "../src/ui/friend-picker";
import { Button, Notice, T } from "../src/ui/kit";
import { haptic } from "../src/ui/motion";
import { SkeletonList } from "../src/ui/skeleton";

/** A new group chat (the site's /messages/groups/new): a name and friends; its creator is its admin. */
export default function NewGroup() {
  const router = useRouter();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void supabase()
      .rpc("my_friends")
      .then(({ data }) => setFriends(((data ?? []) as (Friend & { relation: string })[]).filter((f) => f.relation === "friend")));
  }, []);
  if (!friends) return <SkeletonList count={5} height={60} gap={8} />;
  if (friends.length === 0) {
    return (
      <EmptyState icon="players" title={st("groups.noFriends")} body={st("groups.noFriendsBody")}>
        <View style={{ width: 200 }}>
          <Button label={st("groups.toFriends")} onPress={() => router.replace("/friends")} />
        </View>
      </EmptyState>
    );
  }
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <T muted>{st("groups.newDescription")}</T>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <FormRow label={st("groups.nameLabel")}>
        <Input value={name} onChangeText={setName} maxLength={60} placeholder={st("groups.namePlaceholder")} accessibilityLabel={st("groups.nameLabel")} />
      </FormRow>
      <FormRow label={st("groups.pickLabel")}>
        <FriendPicker friends={friends} picked={picked} onChange={setPicked} />
      </FormRow>
      <Button
        label={busy ? st("groups.creating") : st("groups.create")}
        busy={busy}
        disabled={!name.trim() || picked.length === 0}
        onPress={async () => {
          setBusy(true);
          setError(null);
          const { data, error: e } = await supabase().rpc("create_group", { p_title: name.trim(), p_member_ids: picked });
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          router.replace({ pathname: "/chat/[id]", params: { id: data as string, title: name.trim() } });
        }}
      />
    </ScrollView>
  );
}
