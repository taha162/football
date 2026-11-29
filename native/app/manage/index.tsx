import { useCallback, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { st } from "../../src/lib/texts";
import { myVenues } from "../../src/lib/venue-manage";
import { EmptyState, SmallButton, Tag, WideButton } from "../../src/ui/bits";
import { T } from "../../src/ui/kit";
import { Rise } from "../../src/ui/motion";
import { SkeletonList } from "../../src/ui/skeleton";
import { useColors } from "../../src/ui/theme";
import { VenueCard, type VenueCardData } from "../../src/ui/venue-card";

/** The venues the member runs (the site's /manage/venues): each with its role and its dashboard. */
export default function ManageVenues() {
  const colors = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const [rows, setRows] = useState<{ role: string; venue: Record<string, unknown> }[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    if (session) setRows(await myVenues(session.user.id));
  }, [session]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={rows ?? []}
      keyExtractor={(r) => String(r.venue.id)}
      numColumns={2}
      columnWrapperStyle={{ gap: 12 }}
      contentContainerStyle={{ padding: 20, gap: 14, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View style={{ gap: 12, paddingBottom: 4 }}>
          <T muted>{st("venueDashboard.description")}</T>
          <WideButton icon="add" label={st("venueDashboard.add")} primary onPress={() => router.push("/manage/venue-new")} />
        </View>
      }
      ListEmptyComponent={rows === null ? <SkeletonList count={2} height={220} /> : <EmptyState icon="venue" title={st("venueDashboard.empty")} body={st("venueDashboard.emptyBody")} />}
      renderItem={({ item, index }) => (
        <Rise index={index} style={{ flex: 1 / 2, gap: 8 }}>
          <VenueCard venue={item.venue as unknown as VenueCardData} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Tag text={st(`venueDashboard.role.${item.role}`)} tone={colors.accentText} />
            <View style={{ flex: 1 }} />
            <SmallButton icon="settings" label={st("venueDashboard.manage")} onPress={() => router.push(`/manage/venue/${String(item.venue.id)}`)} />
          </View>
        </Rise>
      )}
    />
  );
}
