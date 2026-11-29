import { useState } from "react";
import { View } from "react-native";
import { dbCode, errorText } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { st } from "../lib/texts";
import { Input } from "./form";
import { Button, Notice } from "./kit";
import { haptic } from "./motion";
import { Stars } from "./stars";

/** A venue's rating, from a match played there or a booking (the site's submitVenueReviewAction). */
export function VenueReview({ venueId, matchId, bookingId, onDone }: { venueId: string; matchId?: string; bookingId?: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={{ gap: 14 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Stars label={st("review.venueExperience")} value={rating} onChange={setRating} />
      <Input value={comment} onChangeText={setComment} multiline maxLength={500} placeholder={st("review.commentPlaceholder")} accessibilityLabel={st("review.comment")} />
      <Button
        label={st("review.submit")}
        busy={busy}
        disabled={!rating}
        onPress={async () => {
          setBusy(true);
          setError(null);
          const { error: e } = await supabase().rpc("submit_venue_review", { p_venue_id: venueId, p_rating: rating, p_match_id: matchId, p_booking_id: bookingId, p_comment: comment.trim() || undefined });
          setBusy(false);
          if (e) return setError(errorText(dbCode(e)));
          haptic.success();
          onDone();
        }}
      />
    </View>
  );
}
