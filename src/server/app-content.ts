"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bool, dbErrorCode, fail, ok, str, zodFieldErrors, type ActionState } from "@/lib/actions";
import { logger } from "@/lib/log";
import { inspectImage, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

/**
 * What the phone app shows from the admins (migration 0058): the home
 * screen's picture banners (2:1, up to ten, each with a link to a page of the
 * app or a web address) and the notice that a new version is out. The
 * database checks the admin role on every call; storage lets only admins
 * write the pictures.
 */

const BUCKET = "home-banners";
const PAGE = "/[locale]/admin/app";

/** A page of the app (/venues/…) or a web address; empty for none. */
const link = z
  .string()
  .trim()
  .max(500, "too_long")
  .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v) || /^\/[A-Za-z0-9/_?=&.-]*$/.test(v), "invalid_link");

export async function addBannerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = link.safeParse(str(fd, "link") ?? "");
  if (!parsed.success) return fail("validation", zodFieldErrors(parsed.error));
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return fail("validation", { image: "required" });
  const img = await inspectImage(file);
  if (!img.ok) return fail("validation", { image: img.error });
  const supabase = await createClient();
  const path = randomFileName(img.ext);
  const { error: upError } = await supabase.storage.from(BUCKET).upload(path, img.bytes, { cacheControl: UPLOAD_CACHE_SECONDS, contentType: img.mime, upsert: false });
  if (upError) {
    logger.warn("banner_upload_failed", { message: upError.message.slice(0, 120) });
    return fail("upload_failed");
  }
  const { error } = await supabase.rpc("admin_add_home_banner", { p_image_path: path, p_link: parsed.data || undefined });
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);
    return fail(dbErrorCode(error, "admin_add_home_banner"));
  }
  revalidatePath(PAGE, "page");
  return ok("banner_added");
}

export async function updateBannerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.string().uuid().safeParse(str(fd, "id"));
  const parsed = link.safeParse(str(fd, "link") ?? "");
  if (!id.success) return fail("validation");
  if (!parsed.success) return fail("validation", zodFieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_home_banner", { p_id: id.data, p_link: parsed.data, p_is_active: bool(fd, "active") });
  if (error) return fail(dbErrorCode(error, "admin_update_home_banner"));
  revalidatePath(PAGE, "page");
  return ok("banner_saved");
}

export async function deleteBannerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = z.string().uuid().safeParse(str(fd, "id"));
  if (!id.success) return fail("validation");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_delete_home_banner", { p_id: id.data });
  if (error) return fail(dbErrorCode(error, "admin_delete_home_banner"));
  if (typeof data === "string") await supabase.storage.from(BUCKET).remove([data]);
  revalidatePath(PAGE, "page");
  return ok("banner_deleted");
}

/** Moves a banner one place up or down. */
export async function moveBannerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = str(fd, "id");
  const dir = str(fd, "dir") === "up" ? -1 : 1;
  const supabase = await createClient();
  const { data: rows, error: readError } = await supabase.from("home_banners").select("id").order("position").order("created_at");
  if (readError) return fail(dbErrorCode(readError, "home_banners"));
  const ids = (rows ?? []).map((r) => r.id as string);
  const at = ids.indexOf(id ?? "");
  const to = at + dir;
  if (at < 0 || to < 0 || to >= ids.length) return ok("banner_saved");
  [ids[at], ids[to]] = [ids[to], ids[at]];
  const { error } = await supabase.rpc("admin_order_home_banners", { p_ids: ids });
  if (error) return fail(dbErrorCode(error, "admin_order_home_banners"));
  revalidatePath(PAGE, "page");
  return ok("banner_saved");
}

export async function saveAppUpdateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const url = z
    .string()
    .trim()
    .max(490, "too_long")
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "invalid_link");
  const parsed = z
    .object({
      build: z.coerce.number().int().min(0, "invalid").max(1_000_000, "invalid"),
      title: z.string().trim().max(80, "too_long"),
      body: z.string().trim().max(600, "too_long"),
      android_url: url,
      ios_url: url,
    })
    .safeParse({ build: str(fd, "build") ?? "0", title: str(fd, "title") ?? "", body: str(fd, "body") ?? "", android_url: str(fd, "android_url") ?? "", ios_url: str(fd, "ios_url") ?? "" });
  if (!parsed.success) return fail("validation", zodFieldErrors(parsed.error));
  const active = bool(fd, "active");
  if (active && !parsed.data.title) return fail("validation", { title: "required" });
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_app_update", {
    p_active: active,
    p_build: parsed.data.build,
    p_title: parsed.data.title,
    p_body: parsed.data.body,
    p_android_url: parsed.data.android_url,
    p_ios_url: parsed.data.ios_url,
  });
  if (error) return fail(dbErrorCode(error, "admin_set_app_update"));
  revalidatePath(PAGE, "page");
  return ok("app_update_saved");
}
