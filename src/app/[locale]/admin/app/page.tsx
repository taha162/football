import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";
import { versionOfBuild } from "@/lib/app-version";
import { formatDateTime } from "@/lib/format";
import { publicStorageUrl } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { addBannerAction, deleteBannerAction, moveBannerAction, saveAppUpdateAction, sendBroadcastAction, updateBannerAction } from "@/server/app-content";
import { ActionForm, FormField, Hidden, SubmitButton } from "@/components/ui/action-form";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Checkbox, controlProps, Input, Textarea } from "@/components/ui/field";
import { Alert, Badge, Card, CardBody, PageHeader, Section } from "@/components/ui/primitives";

type Banner = { id: string; image_path: string; link: string | null; position: number; is_active: boolean };
type AppUpdate = { active: boolean; build: number; title: string; body: string; android_url: string; ios_url: string };
type Broadcast = { id: string; title: string; body: string; image_path: string | null; link: string | null; recipients: number; created_at: string };

/**
 * What the phone app shows from the admins (admins only; migration 0058):
 * the home screen's picture banners and the new-version notice. The same
 * settings are in the app's own admin screen.
 */
export default async function AdminAppPage() {
  const locale = await getLocale();
  const fmt = (iso: string) => formatDateTime(iso, locale, "Asia/Baghdad");
  if (!(await getCurrentUser())?.isAdmin) redirect({ href: "/admin", locale });
  const t = await getTranslations("admin.app");
  const supabase = await createClient();
  const [{ data: banners, error: bannersError }, { data: setting }, { data: sent }] = await Promise.all([
    supabase.from("home_banners").select("id, image_path, link, position, is_active").order("position").order("created_at"),
    supabase.from("platform_settings").select("value").eq("key", "app.update").maybeSingle(),
    // Before migration 0062 the table is missing: no list, and sending says the update is needed.
    supabase.from("broadcasts").select("id, title, body, image_path, link, recipients, created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  const broadcasts = (sent ?? []) as Broadcast[];
  const list = (banners ?? []) as Banner[];
  const update = (setting?.value ?? { active: false, build: 0, title: "", body: "", android_url: "", ios_url: "" }) as AppUpdate;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {bannersError ? <Alert tone="warning">{t("needsMigration")}</Alert> : null}

      <Section title={t("broadcast")} id="broadcast">
        <p className="text-sm text-muted">{t("broadcastHint")}</p>
        <Card>
          <CardBody>
            <ActionForm action={sendBroadcastAction} resetOnSuccess className="gap-3">
              <FormField name="title" label={t("broadcastTitle")}>
                <Input {...controlProps("title")} maxLength={80} required />
              </FormField>
              <FormField name="body" label={t("broadcastBody")}>
                <Textarea {...controlProps("body")} maxLength={500} rows={4} required />
              </FormField>
              <FormField name="image" label={t("broadcastImage")} hint={t("broadcastImageHint")}>
                <Input {...controlProps("image")} type="file" accept="image/jpeg,image/png,image/webp" />
              </FormField>
              <FormField name="link" id="broadcast-link" label={t("broadcastLink")} hint={t("linkHint")}>
                <Input id="broadcast-link" name="link" dir="ltr" placeholder="/tournaments · https://…" />
              </FormField>
              {/* Ticked on purpose: it goes to everyone and can't be taken back. */}
              <Checkbox name="confirm" value="1" required label={t("broadcastConfirm")} />
              <SubmitButton>{t("broadcastSend")}</SubmitButton>
            </ActionForm>
          </CardBody>
        </Card>
        {broadcasts.length ? (
          <>
            <h3 className="text-sm font-semibold">{t("broadcastRecent")}</h3>
            <ul className="flex flex-col gap-2">
              {broadcasts.map((b) => (
                <li key={b.id}>
                  <Card>
                    <CardBody className="flex items-start gap-3">
                      {b.image_path ? (
                        // eslint-disable-next-line @next/next/no-img-element -- an admin preview of an uploaded picture
                        <img src={publicStorageUrl("broadcasts", b.image_path) ?? ""} alt="" className="size-16 shrink-0 rounded-lg border border-line object-cover" />
                      ) : null}
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="font-semibold" dir="auto">{b.title}</p>
                        <p className="line-clamp-2 text-sm text-muted" dir="auto">{b.body}</p>
                        <p className="text-xs text-faint">
                          <time dateTime={b.created_at}>{fmt(b.created_at)}</time> · {t("broadcastRecipients", { count: b.recipients })}
                          {b.link ? <span dir="ltr"> · {b.link}</span> : null}
                        </p>
                      </div>
                    </CardBody>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Section>

      <Section title={t("banners")} id="banners">
        <p className="text-sm text-muted">{t("bannersHint")}</p>
        <ul className="flex flex-col gap-3">
          {list.map((b, i) => (
            <li key={b.id}>
              <Card>
                <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  {/* eslint-disable-next-line @next/next/no-img-element -- an admin preview of an uploaded picture */}
                  <img
                    src={publicStorageUrl("home-banners", b.image_path) ?? ""}
                    alt=""
                    className="aspect-[2/1] w-full rounded-xl border border-line object-cover sm:w-64"
                  />
                  <div className="flex flex-1 flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={b.is_active ? "success" : "neutral"}>{b.is_active ? t("shown") : t("hidden")}</Badge>
                      <span className="text-xs text-muted">#{i + 1}</span>
                    </div>
                    <ActionForm action={updateBannerAction} className="gap-2">
                      <Hidden values={{ id: b.id }} />
                      <FormField name="link" id={`link-${b.id}`} label={t("link")} hint={t("linkHint")}>
                        <Input id={`link-${b.id}`} name="link" defaultValue={b.link ?? ""} dir="ltr" placeholder="/venues/… · https://…" />
                      </FormField>
                      <Checkbox name="active" value="1" defaultChecked={b.is_active} label={t("show")} />
                      <SubmitButton variant="secondary" size="sm">{t("save")}</SubmitButton>
                    </ActionForm>
                    <div className="flex flex-wrap gap-2">
                      {i > 0 ? (
                        <ActionForm action={moveBannerAction}>
                          <Hidden values={{ id: b.id, dir: "up" }} />
                          <SubmitButton variant="ghost" size="sm">{t("up")}</SubmitButton>
                        </ActionForm>
                      ) : null}
                      {i < list.length - 1 ? (
                        <ActionForm action={moveBannerAction}>
                          <Hidden values={{ id: b.id, dir: "down" }} />
                          <SubmitButton variant="ghost" size="sm">{t("down")}</SubmitButton>
                        </ActionForm>
                      ) : null}
                      <ConfirmAction action={deleteBannerAction} values={{ id: b.id }} label={t("delete")} title={t("deleteTitle")} confirmLabel={t("delete")} />
                    </div>
                  </div>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
        {list.length < 10 ? (
          <Card>
            <CardBody>
              <ActionForm action={addBannerAction} resetOnSuccess className="gap-3">
                <FormField name="image" label={t("image")} hint={t("imageHint")}>
                  <Input {...controlProps("image")} type="file" accept="image/jpeg,image/png,image/webp" required />
                </FormField>
                <FormField name="link" id="link-new" label={t("link")} hint={t("linkHint")}>
                  <Input id="link-new" name="link" dir="ltr" placeholder="/venues/… · https://…" />
                </FormField>
                <SubmitButton>{t("add")}</SubmitButton>
              </ActionForm>
            </CardBody>
          </Card>
        ) : (
          <p className="text-sm text-muted">{t("full")}</p>
        )}
      </Section>

      <Section title={t("update")} id="update">
        <Card>
          <CardBody>
            <ActionForm action={saveAppUpdateAction} className="gap-3">
              <p className="text-sm text-muted">{t("updateHint")}</p>
              <Checkbox name="active" value="1" defaultChecked={update.active} label={t("updateActive")} />
              <FormField name="version" label={t("version")} hint={t("versionHint")}>
                <Input
                  {...controlProps("version")}
                  defaultValue={versionOfBuild(update.build) ?? (update.build ? String(update.build) : "")}
                  dir="ltr"
                  inputMode="decimal"
                  placeholder="1.0.1"
                />
              </FormField>
              <FormField name="title" label={t("updateTitle")}>
                <Input {...controlProps("title")} defaultValue={update.title} maxLength={80} />
              </FormField>
              <FormField name="body" label={t("updateBody")}>
                <Textarea {...controlProps("body")} defaultValue={update.body} maxLength={600} rows={4} />
              </FormField>
              <FormField name="android_url" label={t("androidUrl")}>
                <Input {...controlProps("android_url")} defaultValue={update.android_url} dir="ltr" placeholder="https://…" />
              </FormField>
              <FormField name="ios_url" label={t("iosUrl")}>
                <Input {...controlProps("ios_url")} defaultValue={update.ios_url} dir="ltr" placeholder="https://…" />
              </FormField>
              <SubmitButton>{t("save")}</SubmitButton>
            </ActionForm>
          </CardBody>
        </Card>
      </Section>
    </>
  );
}
