import { useState } from "react";
import { ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { dbCode, errorText } from "../src/lib/errors";
import { comingDays } from "../src/lib/format";
import { tournamentActions } from "../src/lib/tournaments";
import { st } from "../src/lib/texts";
import { T } from "../src/ui/kit";
import { haptic } from "../src/ui/motion";
import { TournamentForm } from "../src/ui/tournament-form";

/** A new tournament (the site's /tournaments/new): a draft until registration opens; its management opens next. */
export default function NewTournament() {
  const router = useRouter();
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = comingDays(30);
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <T muted>{st("tournamentForm.createDescription")}</T>
      <TournamentForm
        initial={{
          name: "",
          city_id: profile?.city_id ?? "",
          format: "5v5",
          tournament_format: "round_robin",
          team_capacity: 8,
          group_count: 2,
          advance_per_group: 2,
          min_team_size: 5,
          deadline: `${days[7].date} 23:00`,
          starts_on: days[14].date,
          ends_on: days[21].date,
          points_win: 3,
          points_draw: 1,
          points_loss: 0,
        }}
        busy={busy}
        error={error}
        onSubmit={async (v) => {
          setBusy(true);
          setError(null);
          const { data, error: e } = await tournamentActions.upsert(null, v);
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          router.replace(`/tournament-manage/${data as string}`);
        }}
      />
    </ScrollView>
  );
}
