import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ADMIN_ONLY, ADMIN_SECTIONS, type AdminSection } from "../../src/lib/admin";
import { useAuth } from "../../src/lib/auth";
import { supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Audit, Bookings, Content, Overview, Promotions, Reports, Settings, Users, Venues } from "../../src/ui/admin-sections";
import { Chips } from "../../src/ui/admin-kit";
import { EmptyState } from "../../src/ui/bits";
import { Notice, T } from "../../src/ui/kit";
import { Rise } from "../../src/ui/motion";
import { useColors } from "../../src/ui/theme";

/**
 * The admin and moderator pages (the site's /admin), in one screen with its
 * sections. Showing them is a convenience: the database checks the role
 * again for everything read here and every action.
 */
export default function Admin() {
  const colors = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string }>();
  const { session, profile } = useAuth();
  const roles = profile?.roles ?? [];
  const isAdmin = roles.includes("admin");
  const allowed = ADMIN_SECTIONS.filter((s) => isAdmin || !ADMIN_ONLY.includes(s));
  const [section, setSection] = useState<AdminSection>(allowed.find((s) => s === params.section) ?? "overview");
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [noSecondFactor, setNoSecondFactor] = useState(false);
  useEffect(() => {
    void supabase()
      .auth.mfa.listFactors()
      .then(({ data }) => setNoSecondFactor(!(data?.totp ?? []).some((f) => f.status === "verified")));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  if (!session || !(isAdmin || roles.includes("moderator"))) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20 }}>
        <EmptyState icon="lock" title={st("errors.forbidden")} />
      </View>
    );
  }
  const say = (tone: "success" | "danger", text: string) => setNotice({ tone, text });
  const go = (s: string) => {
    const next = allowed.find((x) => x === s);
    if (next) setSection(next);
  };
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        <T weight="bold" style={{ color: colors.accentText, fontSize: 12, letterSpacing: 1.5 }}>{st("admin.title")}</T>
        <T muted style={{ fontSize: 12 }}>{isAdmin ? st("admin.roleAdmin") : st("admin.roleModerator")}</T>
      </View>
      <Chips options={allowed.map((s) => ({ value: s, label: st(`admin.nav.${s}`) }))} value={section} onChange={(s) => { setNotice(null); setSection(s); router.setParams({ section: s }); }} />
      {notice ? (
        <Rise from="above">
          <Notice tone={notice.tone}>{notice.text}</Notice>
        </Rise>
      ) : null}
      <Rise key={section} from="fade">
        {section === "overview" ? <Overview go={go} noSecondFactor={noSecondFactor} /> : null}
        {section === "reports" ? <Reports say={say} /> : null}
        {section === "users" ? <Users say={say} me={session.user.id} /> : null}
        {section === "venues" ? <Venues say={say} /> : null}
        {section === "content" ? <Content say={say} /> : null}
        {section === "bookings" ? <Bookings /> : null}
        {section === "promotions" ? <Promotions say={say} /> : null}
        {section === "audit" ? <Audit /> : null}
        {section === "settings" ? <Settings say={say} /> : null}
      </Rise>
    </ScrollView>
  );
}
