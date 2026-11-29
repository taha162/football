import { useState } from "react";
import { ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { st } from "../../src/lib/texts";
import { venueActions } from "../../src/lib/venue-manage";
import { Notice, T } from "../../src/ui/kit";
import { haptic } from "../../src/ui/motion";
import { VenueForm } from "../../src/ui/venue-form";

/**
 * Adding a venue (the site's /manage/venues/new): one court comes with it
 * (named «ساحة 1», bookable straight away once verified); with several, the
 * courts are added next in its dashboard.
 */
export default function NewVenue() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <T muted>{st("venueDashboard.newDescription")}</T>
      <Notice tone="info">{st("venueDashboard.ownershipNote")}</Notice>
      <VenueForm
        creating
        initial={{ name: "", city_id: profile?.city_id ?? "", facilities: [] }}
        busy={busy}
        error={error}
        onSubmit={async (v, { several, court }) => {
          setBusy(true);
          setError(null);
          const { data, error: e } = await venueActions.create(v);
          if (e) {
            setBusy(false);
            return setError(errorText(dbCode(e)));
          }
          const id = data as string;
          if (!several) {
            await venueActions.upsertField(id, { name: st("venueForm.courtName"), surface: court.surface, formats: court.formats, is_covered: court.is_covered, has_lights: court.has_lights, price_per_hour: Number(court.price), is_active: true });
          }
          setBusy(false);
          haptic.success();
          await refreshProfile();
          router.replace({ pathname: "/manage/venue/[id]", params: { id, tab: several ? "fields" : "bookings" } });
        }}
      />
    </ScrollView>
  );
}
