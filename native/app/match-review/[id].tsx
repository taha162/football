import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { loadMatchPage, type MatchPage } from "../../src/lib/match-detail";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Panel } from "../../src/ui/bits";
import { Input } from "../../src/ui/form";
import { Icon } from "../../src/ui/icons";
import { Avatar, Button, Notice, T } from "../../src/ui/kit";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { Skeleton } from "../../src/ui/skeleton";
import { Stars } from "../../src/ui/stars";
import { VenueReview } from "../../src/ui/venue-review";
import { useColors } from "../../src/ui/theme";

type Person = { user_id: string; name: string; avatar: string | null; isOrganizer: boolean };

/**
 * After a match (the site's /matches/[id]/review): the venue and each player
 * who came, rated from 1 to 5 (reliability, punctuality, sportsmanship, and
 * organisation for the organizer), with an optional private comment.
 */
export default function ReviewMatch() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [page, setPage] = useState<MatchPage | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!me) return;
    const [p, { data }] = await Promise.all([loadMatchPage(id, me), supabase().from("reviews").select("subject_user_id, venue_id").eq("reviewer_id", me).eq("match_id", id)]);
    setPage(p);
    setDone(new Set(((data ?? []) as { subject_user_id: string | null; venue_id: string | null }[]).map((r) => r.subject_user_id ?? `venue:${r.venue_id}`)));
  }, [id, me]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!page) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={180} radius={22} />
        <Skeleton height={180} radius={22} />
      </View>
    );
  }
  const m = page.match;
  const people: Person[] = [
    ...(m.organizer_id !== me ? [{ user_id: m.organizer_id, name: m.organizer?.display_name ?? "", avatar: m.organizer?.avatar_path ?? null, isOrganizer: true }] : []),
    ...page.roster
      .filter((r) => r.status === "confirmed" && r.user_id !== me && r.user_id !== m.organizer_id && r.attendance !== "no_show")
      .map((r) => ({ user_id: r.user_id, name: r.profile?.display_name ?? "", avatar: r.profile?.avatar_path ?? null, isOrganizer: false })),
  ];
  const completed = m.status === "completed";

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Tap onPress={() => router.back()} accessibilityRole="link">
        <T weight="bold" style={{ color: colors.accentText, fontSize: 17 }}>{m.title}</T>
      </Tap>
      <T muted>{st("review.description")}</T>
      {!completed ? <Notice tone="info">{st("review.notYet")}</Notice> : null}
      <Notice tone="info">{st("review.privacyNote")}</Notice>
      {completed && m.venue ? (
        <Rise>
          <Panel>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name="venue" size={26} color={colors.accentText} weight="duotone" />
              <T weight="bold" style={{ fontSize: 17, flex: 1 }}>{st("review.venueTitle", { name: m.venue.name })}</T>
            </View>
            {done.has(`venue:${m.venue.id}`) ? <T style={{ color: colors.success }}>{st("review.done")}</T> : <VenueReview venueId={m.venue.id} matchId={m.id} onDone={() => void load()} />}
          </Panel>
        </Rise>
      ) : null}
      {completed && people.length === 0 ? <T muted>{st("review.nobody")}</T> : null}
      {completed
        ? people.map((p, i) => (
            <Rise key={p.user_id} index={i + 1}>
              <Panel>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Avatar uri={publicUrl("avatars", p.avatar)} name={p.name} size={42} />
                  <T weight="bold" style={{ fontSize: 17, flex: 1 }}>{p.name}</T>
                </View>
                {done.has(p.user_id) ? <T style={{ color: colors.success }}>{st("review.done")}</T> : <PlayerReview person={p} matchId={m.id} onDone={() => void load()} />}
              </Panel>
            </Rise>
          ))
        : null}
    </ScrollView>
  );
}

function PlayerReview({ person, matchId, onDone }: { person: Person; matchId: string; onDone: () => void }) {
  const [r, setR] = useState({ reliability: 0, punctuality: 0, sportsmanship: 0, organization: 0 });
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = r.reliability && r.punctuality && r.sportsmanship;
  return (
    <View style={{ gap: 14 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Stars label={st("review.reliability")} value={r.reliability} onChange={(n) => setR({ ...r, reliability: n })} />
      <Stars label={st("review.punctuality")} value={r.punctuality} onChange={(n) => setR({ ...r, punctuality: n })} />
      <Stars label={st("review.sportsmanship")} value={r.sportsmanship} onChange={(n) => setR({ ...r, sportsmanship: n })} />
      {person.isOrganizer ? <Stars label={st("review.organization")} value={r.organization} onChange={(n) => setR({ ...r, organization: n })} /> : null}
      <Input value={comment} onChangeText={setComment} multiline maxLength={500} placeholder={st("review.commentPlaceholder")} accessibilityLabel={st("review.comment")} />
      <Button
        label={st("review.submit")}
        busy={busy}
        disabled={!ready}
        onPress={async () => {
          setBusy(true);
          setError(null);
          const { error: e } = await supabase().rpc("submit_player_review", {
            p_match_id: matchId,
            p_subject_user_id: person.user_id,
            p_reliability: r.reliability,
            p_punctuality: r.punctuality,
            p_sportsmanship: r.sportsmanship,
            p_organization: person.isOrganizer && r.organization ? r.organization : undefined,
            p_comment: comment.trim() || undefined,
          });
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          onDone();
        }}
      />
    </View>
  );
}
