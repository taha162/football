import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { dbCode, errorText } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { st } from "../lib/texts";
import { Choice } from "./choice";
import { Icon } from "./icons";
import { Notice, T } from "./kit";
import { haptic, Tap } from "./motion";
import { BottomSheet } from "./select";
import { fonts, useColors } from "./theme";

const CATEGORIES = ["spam", "harassment", "fake_listing", "fraudulent_booking", "inappropriate_content", "unsafe_behavior", "other"] as const;

/** «إبلاغ»: a quiet link that opens the report sheet (the site's ReportButton). */
export function ReportLink({ target, id }: { target: "match" | "user" | "venue" | "team" | "message" | "tournament"; id: string }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tap onPress={() => setOpen(true)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "center", padding: 10 }}>
        <Icon name="flag" size={16} color={colors.faint} />
        <T style={{ color: colors.faint }}>{st("report.open")}</T>
      </Tap>
      {open ? <ReportSheet target={target} id={id} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Reporting something to the moderators (create_report); the person reported is never told who. */
export function ReportSheet({ target, id, onClose }: { target: string; id: string; onClose: () => void }) {
  const colors = useColors();
  const [category, setCategory] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <BottomSheet title={st("report.title")} onClose={onClose}>
      {(close) => (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 14, paddingBottom: 10 }} keyboardShouldPersistTaps="handled">
          {done ? (
            <>
              <Notice tone="success">{st("success.report_submitted")}</Notice>
              <Tap onPress={close} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}>
                <T weight="bold">تم</T>
              </Tap>
            </>
          ) : (
            <>
              <T muted>{st("report.description")}</T>
              {error ? <Notice tone="danger">{error}</Notice> : null}
              <T weight="bold">{st("report.category")}</T>
              <Choice title={st("report.category")} options={CATEGORIES.map((c) => ({ value: c, label: st(`report.categories.${c}`) }))} value={category} onChange={(v) => setCategory(v as string)} />
              <T weight="bold">{st("report.details")}</T>
              <TextInput
                value={details}
                onChangeText={setDetails}
                multiline
                maxLength={1000}
                accessibilityLabel={st("report.details")}
                style={{ minHeight: 90, borderRadius: 16, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, color: colors.ink, padding: 14, fontFamily: fonts.regular, fontSize: 16, textAlign: "left", textAlignVertical: "top" }}
              />
              <Tap
                disabled={!category || busy}
                onPress={async () => {
                  setBusy(true);
                  setError(null);
                  const { error: e } = await supabase().rpc("create_report", { p_target_type: target, p_target_id: id, p_category: category, p_details: details.trim() || undefined });
                  setBusy(false);
                  if (e) return setError(errorText(dbCode(e)));
                  haptic.success();
                  setDone(true);
                }}
                feedback="press"
                accessibilityRole="button"
                style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center" }}
              >
                <T weight="bold" style={{ color: "#fff" }}>{st("report.submit")}</T>
              </Tap>
              <View style={{ height: 4 }} />
            </>
          )}
        </ScrollView>
      )}
    </BottomSheet>
  );
}
