import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { notificationArgs, notificationHref } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/server";
import { SeenList } from "@/components/notifications/seen-list";
import { StorageImage } from "@/components/ui/storage-image";
import { buttonClass } from "@/components/ui/button";
import { Container, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/pagination";
import { cn } from "@/lib/cn";
import { publicStorageUrl } from "@/lib/storage";
import { LinkButton } from "@/components/ui/link-button";

export async function generateMetadata({ params }: PageProps<"/[locale]/notifications">): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "notificationsPage" });
  return { title: t("title") };
}

const SIZE = 30;

export default async function NotificationsPage({ params, searchParams }: PageProps<"/[locale]/notifications">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(locale as Locale, "/notifications");
  const t = await getTranslations("notificationsPage");
  const n = await getTranslations("notifications");
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const supabase = await createClient();
  const [{ data }, { data: unread }] = await Promise.all([
    supabase
      .from("notifications")
      .select("*")
      .eq("user_id", user.id)
      // Messages aren't listed here: a red dot on the messages button says there are new ones.
      .neq("type", "new_message")
      .order("created_at", { ascending: false })
      // Same-instant notifications keep one order, so none repeats or goes missing between pages.
      .order("id", { ascending: false })
      .range((page - 1) * SIZE, page * SIZE),
    // Everything unread is read by opening this page, on every page of the list.
    supabase.from("notifications").select("id").eq("user_id", user.id).is("read_at", null).limit(500),
  ]);
  const rows = (data ?? []).slice(0, SIZE);
  const fmt = (iso: string) => formatDateTime(iso, locale, "Asia/Baghdad");

  return (
    <Container className="max-w-3xl py-10">
      <PageHeader
        title={t("title")}
        actions={<LinkButton href="/settings" className={buttonClass("ghost", "sm")}>{t("preferences")}</LinkButton>}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<Bell className="size-10" />} title={t("empty")} />
      ) : (
        <SeenList unreadIds={(unread ?? []).map((r) => r.id)} className="flex flex-col divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {rows.map((r) => {
            const payload = (r.payload ?? {}) as Record<string, unknown>;
            if (r.type === "broadcast") return <BroadcastItem key={r.id} id={r.id} read={Boolean(r.read_at)} payload={payload} at={r.created_at} when={fmt(r.created_at)} newLabel={t("new")} />;
            const key = n.has(r.type) ? r.type : "generic";
            return (
              <li key={r.id} className={cn("flex items-start gap-3 p-4", !r.read_at && "notif-new")}>
                <span aria-hidden="true" className={cn("notif-dot mt-2 size-2 shrink-0 rounded-full", r.read_at ? "bg-transparent" : "bg-accent")} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={notificationHref(r.type, payload)} className="text-sm hover:underline" dir="auto">
                    {!r.read_at ? <span className="sr-only">{t("new")}: </span> : null}
                    {n(key, notificationArgs(payload, fmt))}
                  </Link>
                  <time className="text-xs text-faint" dateTime={r.created_at}>{fmt(r.created_at)}</time>
                </div>
              </li>
            );
          })}
        </SeenList>
      )}
      <div className="mt-6">
        <Pagination pathname="/notifications" query={{}} page={page} hasMore={(data ?? []).length > SIZE} />
      </div>
    </Container>
  );
}

/**
 * A notification from the admins to everyone (migration 0062): their title,
 * text and picture, and their link (a page of the site, or a web address,
 * which opens in a new tab).
 */
function BroadcastItem({ id, read, payload, at, when, newLabel }: { id: string; read: boolean; payload: Record<string, unknown>; at: string; when: string; newLabel: string }) {
  const text = (k: string) => (typeof payload[k] === "string" ? (payload[k] as string) : "");
  const href = notificationHref("broadcast", payload);
  const image = publicStorageUrl("broadcasts", text("image") || null);
  const content = (
    <>
      {!read ? <span className="sr-only">{newLabel}: </span> : null}
      <span className="block font-semibold" dir="auto">{text("title")}</span>
      <span className="mt-0.5 block text-sm text-muted" dir="auto">{text("body")}</span>
    </>
  );
  return (
    <li key={id} className={cn("flex items-start gap-3 p-4", !read && "notif-new")}>
      <span aria-hidden="true" className={cn("notif-dot mt-2 size-2 shrink-0 rounded-full", read ? "bg-transparent" : "bg-accent")} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {href.startsWith("https://") ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{content}</a>
        ) : (
          <Link href={href} className="hover:underline">{content}</Link>
        )}
        {image ? (
          <div className="relative aspect-[2/1] w-full max-w-md overflow-hidden rounded-xl border border-line">
            <StorageImage src={image} alt="" fill sizes="(max-width: 640px) 100vw, 448px" className="object-cover" />
          </div>
        ) : null}
        <time className="text-xs text-faint" dateTime={at}>{when}</time>
      </div>
    </li>
  );
}
