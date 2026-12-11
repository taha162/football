import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";
import { publicStorageUrl } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { addBannerAction, deleteBannerAction, moveBannerAction, saveAppUpdateAction, updateBannerAction } from "@/server/app-content";
import { ActionForm, FormField, Hidden, SubmitButton } from "@/components/ui/action-form";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Checkbox, controlProps, Input, Textarea } from "@/components/ui/field";
import { Alert, Badge, Card, CardBody, PageHeader, Section } from "@/components/ui/primitives";

type Banner = { id: string; image_path: string; link: string | null; position: number; is_active: boolean };
type AppUpdate = { active: boolean; build: number; title: string; body: string; android_url: string; ios_url: string };

/**
 * What the phone app shows from the admins (admins only; migration 0058):
 * the home screen's picture banners and the new-version notice. The same
 * settings are in the app's own admin screen.
 */
export default async function AdminAppPage() {
  const locale = await getLocale();
  if (!(await getCurrentUser())?.isAdmin) redirect({ href: "/admin", locale });
  const t = await getTranslations("admin.app");
  const supabase = await createClient();
  const [{ data: banners, error: bannersError }, { data: setting }] = await Promise.all([
    supabase.from("home_banners").select("id, image_path, link, position, is_active").order("position").order("created_at"),
    supabase.from("platform_settings").select("value").eq("key", "app.update").maybeSingle(),
  ]);
  const list = (banners ?? []) as Banner[];
  const update = (setting?.value ?? { active: false, build: 0, title: "", body: "", android_url: "", ios_url: "" }) as AppUpdate;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {bannersError ? <Alert tone="warning">{t("needsMigration")}</Alert> : null}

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
              <FormField name="build" label={t("build")} hint={t("buildHint")}>
                <Input {...controlProps("build")} type="number" min={0} defaultValue={update.build} dir="ltr" />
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
