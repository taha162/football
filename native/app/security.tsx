import { useCallback, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { errorText } from "../src/lib/errors";
import { hasSecondFactor, secondFactor } from "../src/lib/second-factor";
import { st } from "../src/lib/texts";
import { Panel, Section, SmallButton, WideButton } from "../src/ui/bits";
import { FormRow, Input } from "../src/ui/form";
import { Icon } from "../src/ui/icons";
import { Button, Notice, T } from "../src/ui/kit";
import { haptic } from "../src/ui/motion";
import { Skeleton } from "../src/ui/skeleton";
import { fonts, useColors } from "../src/ui/theme";

type Setup = { factorId: string; qr: string; secret: string; uri: string };

/**
 * Security (the site's settings «التحقق بخطوتين»): an authenticator app's
 * code after the password. On the phone, «فتح تطبيق المصادقة» adds the
 * account to the app directly; the QR code and the key are there too.
 */
export default function Security() {
  const colors = useColors();
  const router = useRouter();
  const [on, setOn] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => setOn(await hasSecondFactor()), []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const run = async (step: "start" | "confirm" | "off") => {
    setBusy(true);
    setNotice(null);
    const res = await secondFactor<Setup>(step, { code, factorId: setup?.factorId });
    setBusy(false);
    if (res.error) return setNotice({ tone: "danger", text: errorText(res.field?.error ?? res.error) });
    if (step === "start") return setSetup(res.data ?? null);
    haptic.success();
    setCode("");
    setSetup(null);
    setNotice({ tone: "success", text: st(`success.${step === "confirm" ? "second_factor_on" : "second_factor_off"}`) });
    await load();
  };

  if (on === null) return <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20 }}><Skeleton height={200} radius={22} /></View>;
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Section title={st("settings.secondFactor")}>
        <Panel>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: on ? `${colors.success}22` : colors.surface2, alignItems: "center", justifyContent: "center" }}>
              <Icon name={on ? "verified" : "lock"} size={26} color={on ? colors.success : colors.muted} weight="duotone" />
            </View>
            <View style={{ flex: 1 }}>
              <T weight="bold" style={{ fontSize: 16 }}>{on ? st("settings.secondFactorOn") : st("settings.secondFactor")}</T>
              <T muted style={{ fontSize: 13 }}>{on ? st("settings.secondFactorOnHint") : st("settings.secondFactorIntro")}</T>
            </View>
          </View>
        </Panel>

        {on ? (
          <Panel style={{ gap: 12 }}>
            <FormRow label={st("settings.secondFactorOffLabel")} hint={st("settings.secondFactorOffHint")}>
              <Input value={code} onChangeText={(c) => setCode(c.replace(/[^\d]/g, "").slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" maxLength={6} style={{ fontFamily: fonts.score, fontSize: 26, letterSpacing: 6, textAlign: "center" }} accessibilityLabel={st("settings.secondFactorCodeLabel")} />
            </FormRow>
            <Button label={st("settings.secondFactorTurnOff")} variant="danger" busy={busy} disabled={code.length !== 6} onPress={() => void run("off")} />
          </Panel>
        ) : setup ? (
          <Panel style={{ gap: 14 }}>
            <T>1. {st("settings.secondFactorStep1")}</T>
            <WideButton icon="lock" label="فتح تطبيق المصادقة وإضافة الحساب" primary onPress={() => void Linking.openURL(setup.uri).catch(() => setNotice({ tone: "danger", text: st("settings.secondFactorStep1") }))} />
            <T>2. {st("settings.secondFactorStep2")}</T>
            <View style={{ alignSelf: "center", backgroundColor: "#fff", borderRadius: 18, padding: 12 }}>
              <Image source={{ uri: setup.qr }} style={{ width: 200, height: 200 }} contentFit="contain" accessibilityLabel={st("settings.secondFactorQrAlt")} />
            </View>
            <T muted style={{ fontSize: 13 }}>{st("settings.secondFactorKeyHint")}</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface2, borderRadius: 14, padding: 12 }}>
              <T selectable style={{ flex: 1, fontFamily: fonts.scoreSemi, fontSize: 16, letterSpacing: 1, direction: "ltr" }}>{setup.secret}</T>
              <SmallButton icon={copied ? "check" : "copy"} label={copied ? st("settings.secondFactorCopied") : st("settings.secondFactorCopy")} onPress={async () => { await Clipboard.setStringAsync(setup.secret); setCopied(true); haptic.tap(); }} />
            </View>
            <T>3. {st("settings.secondFactorStep3")}</T>
            <Input value={code} onChangeText={(c) => setCode(c.replace(/[^\d]/g, "").slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" maxLength={6} style={{ fontFamily: fonts.score, fontSize: 26, letterSpacing: 6, textAlign: "center" }} accessibilityLabel={st("settings.secondFactorCodeLabel")} />
            <Button label={st("settings.secondFactorConfirm")} busy={busy} disabled={code.length !== 6} onPress={() => void run("confirm")} />
            <Button label={st("settings.secondFactorCancel")} variant="ghost" onPress={() => { setSetup(null); setCode(""); }} />
          </Panel>
        ) : (
          <Button label={st("settings.secondFactorTurnOn")} busy={busy} onPress={() => void run("start")} />
        )}
      </Section>
      <Section title="كلمة المرور">
        <WideButton icon="lock" label="تغيير كلمة المرور" onPress={() => router.push("/forgot")} />
      </Section>
    </ScrollView>
  );
}
