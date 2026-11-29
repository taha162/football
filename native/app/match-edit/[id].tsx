import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { loadMatchPage } from "../../src/lib/match-detail";
import { supabase } from "../../src/lib/supabase";
import { MatchForm, matchArgs, type MatchValues } from "../../src/ui/match-form";
import { haptic } from "../../src/ui/motion";
import { Skeleton } from "../../src/ui/skeleton";
import { useColors } from "../../src/ui/theme";

/** "YYYY-MM-DD" and "HH:MM" in Baghdad (UTC+3, no summer time) for a moment. */
function baghdad(iso: string) {
  const d = new Date(Date.parse(iso) + 3 * 3_600_000).toISOString();
  return { day: d.slice(0, 10), time: d.slice(11, 16) };
}

/** Changing a match (the site's /matches/[id]/edit), before it starts; update_match checks it again. */
export default function EditMatch() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const [initial, setInitial] = useState<MatchValues | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    void loadMatchPage(id, session.user.id).then((page) => {
      if (!page) return;
      const m = page.match;
      const start = baghdad(m.starts_at);
      setInitial({
        title: m.title,
        description: m.description ?? "",
        matchType: (m.match_type as MatchValues["matchType"]) ?? "open",
        teamId: "",
        cityId: m.city?.id ?? "",
        areaId: m.area_id ?? "",
        venueId: m.venue_id ?? "",
        fieldId: m.field?.id ?? "",
        locationNote: m.location_note ?? "",
        externalBooking: m.booking_status === "external",
        day: start.day,
        time: start.time,
        duration: Math.round((Date.parse(m.ends_at) - Date.parse(m.starts_at)) / 60000),
        format: m.format,
        totalPlayers: String(m.total_players),
        reservedSpots: String(m.reserved_spots),
        positionsNeeded: m.positions_needed ?? {},
        skill: m.skill_level ?? "",
        organizerPlays: true,
        organizerPosition: "",
        totalCost: m.total_cost != null ? String(m.total_cost) : "",
        payingPlayers: m.paying_players != null ? String(m.paying_players) : "",
        pricePerPlayer: m.total_cost == null && m.price_per_player ? String(m.price_per_player) : "",
        costIsEstimate: m.cost_is_estimate,
        collector: m.payment_collector,
        paymentNotes: m.payment_notes ?? "",
        visibility: (m.visibility as MatchValues["visibility"]) ?? "public",
        joinPolicy: (m.join_policy as MatchValues["joinPolicy"]) ?? "open",
        leaveDeadline: m.leave_deadline_hours,
        rules: m.rules ?? "",
        repeatWeeks: 0,
      });
    });
  }, [id, session]);

  if (!initial) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={200} radius={22} />
        <Skeleton height={300} radius={22} />
      </View>
    );
  }
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <MatchForm
        userId={session?.user.id ?? ""}
        editing
        initial={initial}
        busy={busy}
        error={error}
        onSubmit={async (v) => {
          setBusy(true);
          setError(null);
          const { error: e } = await supabase().rpc("update_match", { p_match_id: id, ...matchArgs(v) });
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          router.back();
        }}
      />
    </ScrollView>
  );
}
