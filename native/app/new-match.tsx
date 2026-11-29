import { useState } from "react";
import { ScrollView } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { dbCode, errorText } from "../src/lib/errors";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { T } from "../src/ui/kit";
import { emptyMatch, MatchForm, matchArgs } from "../src/ui/match-form";
import { haptic } from "../src/ui/motion";

/**
 * Organising a match (the site's /matches/new), every option of the site's
 * form; from a team's page it starts as «فريق يحتاج لاعبين». Saved with the
 * same create_match, which checks everything again; the match opens after.
 */
export default function NewMatch() {
  const router = useRouter();
  const { team } = useLocalSearchParams<{ team?: string }>();
  const { profile, session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initial = { ...emptyMatch(profile?.city_id ?? ""), ...(team ? { matchType: "team_needs_players" as const, teamId: team } : {}), organizerPosition: profile?.positions?.[0] ?? "" };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <T muted>{st("matchForm.createDescription")}</T>
      <MatchForm
        userId={session?.user.id ?? ""}
        initial={initial}
        busy={busy}
        error={error}
        onSubmit={async (v, publish) => {
          setBusy(true);
          setError(null);
          const { data, error: e } = await supabase().rpc("create_match", {
            ...matchArgs(v),
            p_city_id: v.cityId,
            p_format: v.format,
            p_match_type: v.matchType,
            p_team_id: v.matchType === "team_needs_players" ? v.teamId : undefined,
            p_organizer_plays: v.organizerPlays,
            p_organizer_position: v.organizerPlays && v.organizerPosition ? v.organizerPosition : undefined,
            p_publish: publish,
            p_repeat_weeks: v.repeatWeeks,
          });
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          router.replace(`/match/${data as string}`);
        }}
      />
    </ScrollView>
  );
}
