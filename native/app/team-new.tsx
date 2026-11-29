import { useState } from "react";
import { ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { dbCode, errorText } from "../src/lib/errors";
import { teamActions } from "../src/lib/teams";
import { st } from "../src/lib/texts";
import { T } from "../src/ui/kit";
import { haptic } from "../src/ui/motion";
import { TeamForm } from "../src/ui/team-form";

/** A new team (the site's /teams/new): its creator is the captain; then its management opens. */
export default function NewTeam() {
  const router = useRouter();
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <T muted>{st("teamForm.createDescription")}</T>
      <TeamForm
        initial={{ city_id: profile?.city_id ?? "" }}
        busy={busy}
        error={error}
        onSubmit={async (v) => {
          setBusy(true);
          setError(null);
          const { data, error: e } = await teamActions.create(v);
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          router.replace(`/team-manage/${data as string}`);
        }}
      />
    </ScrollView>
  );
}
