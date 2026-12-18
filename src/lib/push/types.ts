/** One notification for a phone (src/server/push.ts → fcm.ts / apns.ts). */
export interface PushMessage {
  title: string;
  body: string;
  /** Where tapping it opens, inside the site (no locale): /messages/…, /friends… */
  href: string;
  /** Notifications with the same tag replace each other (one per conversation). */
  tag?: string;
  /** A picture shown large under the text (an https address): the admins' notifications to everyone. */
  image?: string;
}

/** What the push service said about the phone. "gone": it no longer exists or left the app; forget it. */
export type PushResult = "sent" | "gone" | "failed";

export const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");
