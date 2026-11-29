import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { siteApi } from "../src/lib/api";
import { useAuth } from "../src/lib/auth";
import { errorText, fieldText } from "../src/lib/errors";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { Button, Field, Notice, T } from "../src/ui/kit";
import { Rise } from "../src/ui/motion";

type Answer = { ok?: boolean; done?: boolean; left?: "new" | "current"; message?: string; next?: string; ticket?: string; code?: string; link?: string };

/**
 * Adding or changing the account's e-mail or phone number (the site's
 * settings, through /api/app/account with the same checks): the password
 * first; then the code e-mailed to the new address (and, when asked, to the
 * current one), or the code sent from the new number's WhatsApp.
 */
export default function AccountContact() {
  const { kind } = useLocalSearchParams<{ kind: "email" | "phone" }>();
  const router = useRouter();
  const { session } = useAuth();
  const phoneAccount = Boolean(session?.user.email?.endsWith("@phone.malaab.invalid"));
  const current = phoneAccount ? null : (session?.user.email ?? null);
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"start" | "code">("start");
  const [left, setLeft] = useState<"new" | "current">("new");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const call = async (input: Record<string, unknown>) => {
    setBusy(true);
    setNotice(null);
    setFields({});
    // The whole session goes with it (changing the address needs it), and the one that comes back is kept.
    const { data } = await supabase().auth.getSession();
    const res = await siteApi<Answer & { session?: { accessToken: string; refreshToken: string } | null }>("/api/app/account", { ...input, accessToken: data.session?.access_token, refreshToken: data.session?.refresh_token });
    if (res.session) await supabase().auth.setSession({ access_token: res.session.accessToken, refresh_token: res.session.refreshToken });
    setBusy(false);
    if (res.field) setFields({ [res.field.name]: fieldText(res.field.error) });
    else if (res.error) setNotice({ tone: "danger", text: errorText(res.error) });
    return res.error ? null : res;
  };

  const startEmail = async () => {
    if (await call({ op: "email_start", email: value.trim(), current_password: password })) {
      setStep("code");
      setLeft("new");
      setPassword("");
    }
  };
  const confirmEmail = async () => {
    const res = await call({ op: "email_confirm", code, left });
    if (!res) return;
    setCode("");
    if (!res.done) {
      setLeft(res.left ?? "current");
      return;
    }
    await supabase().auth.refreshSession();
    router.replace({ pathname: "/settings", params: { changed: "email" } });
  };
  const startPhone = async () => {
    const res = await call({ op: "phone_start", phone: value.trim(), current_password: password });
    if (res?.ticket) router.push({ pathname: "/verify-whatsapp", params: { ticket: res.ticket, code: res.code ?? "", link: res.link ?? "", purpose: "phone_change" } });
  };

  const email = kind !== "phone";
  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {step === "start" ? (
        <Rise style={{ gap: 14 }}>
          <T weight="bold" style={{ fontSize: 20 }}>{email ? (current ? st("settings.changeEmail") : st("settings.addEmail")) : session?.user.phone ? st("settings.changePhone") : st("settings.addPhone")}</T>
          <Field
            label={email ? st("settings.newEmail") : st("settings.newPhone")}
            hint={email ? undefined : st("settings.newPhoneHint")}
            value={value}
            onChangeText={setValue}
            keyboardType={email ? "email-address" : "phone-pad"}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={email ? "name@example.com" : "07xx xxx xxxx"}
            error={fields.email ?? fields.phone}
            style={{ textAlign: "left", writingDirection: "ltr" }}
          />
          <Field label={st("settings.currentPassword")} hint={st("settings.currentPasswordHint")} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" error={fields.current_password} />
          <Button label={email ? st("settings.sendEmailCode") : st("settings.verifyPhone")} busy={busy} disabled={!value.trim() || !password} onPress={() => void (email ? startEmail() : startPhone())} />
        </Rise>
      ) : (
        <Rise style={{ gap: 14 }}>
          <T>{left === "new" ? st("settings.emailCodeSent", { email: value.trim() }) : st("settings.emailCodeCurrent", { email: current ?? "" })}</T>
          <Field label={st("settings.emailCode")} value={code} onChangeText={(v) => setCode(v.replace(/[^\d]/g, ""))} keyboardType="number-pad" maxLength={10} autoComplete="one-time-code" error={fields.code} style={{ textAlign: "center", letterSpacing: 6, fontSize: 22 }} />
          <Button label={st("settings.confirmEmail")} busy={busy} disabled={code.length < 6} onPress={() => void confirmEmail()} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button
                label={st("settings.resendEmailCode")}
                variant="secondary"
                onPress={async () => {
                  if (await call({ op: "email_resend" })) setNotice({ tone: "success", text: st("success.code_sent") });
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={st("settings.otherEmail")} variant="ghost" onPress={() => { setStep("start"); setCode(""); }} />
            </View>
          </View>
        </Rise>
      )}
    </ScrollView>
  );
}
