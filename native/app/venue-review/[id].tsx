import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Panel } from "../../src/ui/bits";
import { T } from "../../src/ui/kit";
import { VenueReview } from "../../src/ui/venue-review";

/** Rating a venue after a booking there (the site's /venues/[id]/review?booking=…); the database checks it was theirs and done. */
export default function ReviewVenue() {
  const router = useRouter();
  const { id, booking } = useLocalSearchParams<{ id: string; booking?: string }>();
  const [name, setName] = useState("");
  useEffect(() => {
    void supabase().from("venues").select("name").eq("id", id).maybeSingle().then(({ data }) => setName((data as { name?: string } | null)?.name ?? ""));
  }, [id]);
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
      <T weight="bold" style={{ fontSize: 22 }}>{st("review.venueTitle", { name })}</T>
      <T muted>{st("review.privacyNote")}</T>
      <Panel>
        <VenueReview venueId={id} bookingId={booking} onDone={() => router.back()} />
      </Panel>
    </ScrollView>
  );
}
