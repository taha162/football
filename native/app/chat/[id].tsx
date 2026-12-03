import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, TextInput, View } from "react-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Image } from "expo-image";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as Location from "expo-location";
import { Icon } from "../../src/ui/icons";
import { openImage } from "../../src/ui/image-viewer";
import { Video, Voice } from "../../src/ui/media-player";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDay, formatTime } from "../../src/lib/format";
import { pickPicture, siteUpload, type UploadFile } from "../../src/lib/media";
import { pickVideo, sendVideo } from "../../src/lib/video";
import type { UploadTask } from "expo-file-system/legacy";
import { st } from "../../src/lib/texts";
import { Menu, PromptSheet, type MenuItem } from "../../src/ui/menu";
import { haptic, Tap } from "../../src/ui/motion";
import { ReportSheet } from "../../src/ui/report";
import { CallButton } from "../../src/ui/call-screen";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { Loading, Notice, T } from "../../src/ui/kit";
import { fonts, useColors } from "../../src/ui/theme";

interface Message {
  id: number;
  sender_id: string | null;
  body: string;
  image_path: string | null;
  voice_path: string | null;
  video_path: string | null;
  location_lat: number | null;
  location_lng: number | null;
  call_outcome: string | null;
  deleted_at: string | null;
  created_at: string;
  image_url?: string | null;
  voice_url?: string | null;
  video_url?: string | null;
  poster_url?: string | null;
}

const COLUMNS = "id, sender_id, body, image_path, voice_path, video_path, location_lat, location_lng, call_outcome, deleted_at, created_at";
const PAGE = 50;
const thumbOf = (path: string) => `${path.replace(/\.[a-z0-9]+$/i, "")}.thumb.jpg`;
const posterOf = (path: string) => `${path.replace(/\.[a-z0-9]+$/i, "")}.poster.jpg`;

async function sign(bucket: string, paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data } = await supabase().storage.from(bucket).createSignedUrls(paths, 3600);
  return new Map((data ?? []).flatMap((s) => (s.path && s.signedUrl && !s.error ? [[s.path, s.signedUrl] as const] : [])));
}

/**
 * The files are private: signed links for an hour, made with the member's own
 * session (the storage rules let only the conversation's members sign them).
 * Pictures show their small copy when there is one; videos their still.
 */
async function signFiles(list: Message[]): Promise<Message[]> {
  const live = list.filter((m) => !m.deleted_at);
  const [pictures, voices, videos] = await Promise.all([
    sign("message-images", live.flatMap((m) => (m.image_path ? [thumbOf(m.image_path), m.image_path] : []))),
    sign("message-voice", live.flatMap((m) => (m.voice_path ? [m.voice_path] : []))),
    sign("message-videos", live.flatMap((m) => (m.video_path ? [m.video_path, posterOf(m.video_path)] : []))),
  ]);
  return list.map((m) =>
    m.deleted_at
      ? m
      : {
          ...m,
          image_url: m.image_path ? pictures.get(thumbOf(m.image_path)) ?? pictures.get(m.image_path) ?? null : null,
          voice_url: m.voice_path ? voices.get(m.voice_path) ?? null : null,
          video_url: m.video_path ? videos.get(m.video_path) ?? null : null,
          poster_url: m.video_path ? videos.get(posterOf(m.video_path)) ?? null : null,
        },
  );
}

/**
 * A conversation: its messages, live (Supabase Realtime: the database lets
 * only its members' rows through), and the box to write: text, a picture
 * (gallery or camera) or the member's location. Pictures, voice notes and
 * videos play here; a location opens in the phone's maps.
 */
export default function Chat() {
  const colors = useColors();
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const { session } = useAuth();
  const navigation = useNavigation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = session?.user.id;
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [group, setGroup] = useState(false);
  const [locked, setLocked] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const known = useRef(new Set<string>());

  const learnNames = useCallback(async (list: Message[]) => {
    const ids = [...new Set(list.map((m) => m.sender_id).filter((s): s is string => Boolean(s) && !known.current.has(s!)))];
    if (!ids.length) return;
    ids.forEach((s) => known.current.add(s));
    const { data } = await supabase().from("profiles").select("id, display_name").in("id", ids);
    setNames((prev) => ({ ...prev, ...Object.fromEntries((data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name])) }));
  }, []);

  useEffect(() => {
    if (title) navigation.setOptions({ title });
  }, [navigation, title]);

  // The latest page, without what the member deleted for themselves; then read.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const db = supabase();
      const [{ data: conv }, { data: pref }] = await Promise.all([
        db.from("conversations").select("kind, is_locked").eq("id", id).maybeSingle(),
        me ? db.from("conversation_prefs").select("cleared_at").eq("conversation_id", id).eq("user_id", me).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      let q = db.from("messages").select(COLUMNS).eq("conversation_id", id).order("id", { ascending: false }).limit(PAGE);
      const cleared = (pref as { cleared_at?: string | null } | null)?.cleared_at;
      if (cleared) q = q.gt("created_at", cleared);
      const { data } = await q;
      if (!alive) return;
      const list = await signFiles((data ?? []) as Message[]);
      const kind = (conv as { kind?: string } | null)?.kind;
      setGroup(kind !== "direct");
      // A direct conversation: a voice call with the other member from its header (as on the site).
      if (kind === "direct" && me && !(conv as { is_locked?: boolean } | null)?.is_locked) {
        const { data: other } = await db.from("conversation_members").select("user_id, profile:profiles(display_name, avatar_path)").eq("conversation_id", id).neq("user_id", me).maybeSingle();
        const o = other as unknown as { user_id: string; profile: { display_name: string; avatar_path: string | null } | null } | null;
        if (alive && o) {
          const peer = { id: o.user_id, name: o.profile?.display_name ?? "", avatarUrl: publicUrl("avatars", o.profile?.avatar_path) };
          navigation.setOptions({ headerRight: () => <CallButton conversationId={id} peer={peer} /> });
        }
      }
      // A group's information (members, name, photo) from its header.
      if (kind === "group") {
        navigation.setOptions({
          headerRight: () => (
            <Tap onPress={() => router.push(`/group/${id}`)} accessibilityRole="button" accessibilityLabel={st("messages.groupInfo")} hitSlop={8}>
              <Icon name="info" size={24} color={colors.ink} />
            </Tap>
          ),
        });
      }
      setLocked(Boolean((conv as { is_locked?: boolean } | null)?.is_locked));
      setMessages(list);
      void learnNames(list);
      void db.rpc("mark_conversation_read", { p_conversation_id: id });
    })();
    return () => {
      alive = false;
    };
  }, [id, me, learnNames]);

  // Live: new messages, and deletions or edits of those shown.
  useEffect(() => {
    const db = supabase();
    const channel = db
      .channel(`conversation:${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, async (payload) => {
        const [msg] = await signFiles([payload.new as Message]);
        setMessages((prev) => (prev && !prev.some((m) => m.id === msg.id) ? [msg, ...prev] : prev));
        void learnNames([msg]);
        if (msg.sender_id !== me) void db.rpc("mark_conversation_read", { p_conversation_id: id });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, (payload) => {
        const next = payload.new as Message;
        setMessages((prev) => prev?.map((m) => (m.id === next.id ? { ...m, body: next.body, deleted_at: next.deleted_at } : m)) ?? prev);
      })
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  }, [id, me, learnNames]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const { data, error: sendError } = await supabase().rpc("send_message", { p_conversation_id: id, p_body: body });
    setSending(false);
    if (sendError) return setError(errorText(dbCode(sendError)));
    setText("");
    // Shown at once; the live copy is the same message, so it doesn't appear twice.
    if (typeof data === "number" && me) {
      setMessages((prev) => (prev && !prev.some((m) => m.id === data) ? [{ id: data, sender_id: me, body, image_path: null, voice_path: null, video_path: null, location_lat: null, location_lng: null, call_outcome: null, deleted_at: null, created_at: new Date().toISOString() }, ...prev] : prev));
    }
  };

  // A picture or a location goes through the site (/api/app/message), which checks and stores the file as it does for the site.
  const sendAttachment = async (fields: Record<string, string>, files: Record<string, UploadFile> = {}) => {
    setSending(true);
    setError(null);
    const res = await siteUpload<{ id?: number }>("/api/app/message", { conversation_id: id, ...fields }, files);
    setSending(false);
    if (res.error) setError(errorText(res.error));
  };
  const sendPicture = async (source: "library" | "camera") => {
    const picked = await pickPicture(source, { max: 1600, thumb: 480 });
    if (picked) await sendAttachment({}, { image: picked.uri, image_thumb: picked.thumb });
  };
  // A video: a one-time link from the site, the file straight to storage (with its progress), then the message (as on the site).
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const upload = useRef<UploadTask | null>(null);
  const sendVideoFrom = async (source: "library" | "camera") => {
    setError(null);
    const picked = await pickVideo(source);
    if (!picked) return;
    if ("error" in picked) return setError(errorText(picked.error));
    setSending(true);
    setVideoProgress(0);
    const body = text.trim();
    const res = await sendVideo(id, picked, body, setVideoProgress, upload);
    setSending(false);
    setVideoProgress(null);
    if (res.error) return setError(errorText(res.error));
    haptic.success();
    if (body) setText("");
  };
  const cancelVideo = () => {
    void upload.current?.cancelAsync();
    upload.current = null;
  };
  const sendLocation = async () => {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return setError("اسمح للتطبيق بمعرفة موقعك من إعدادات الهاتف لإرساله.");
    setSending(true);
    try {
      const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await sendAttachment({ location_lat: String(here.coords.latitude), location_lng: String(here.coords.longitude), location_accuracy: String(Math.round(here.coords.accuracy ?? 0)) });
    } catch {
      setSending(false);
      setError("تعذّر تحديد موقعك الآن. حاول مرة أخرى.");
    }
  };
  // A voice note: tap the microphone, then send or throw it away; two minutes at most (as on the site).
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);
  const [recording, setRecording] = useState(false);
  const startRecording = async () => {
    setError(null);
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return setError("لم يُسمح باستخدام الميكروفون. فعّله من إعدادات هاتفك (الإعدادات ← الملعب ← الميكروفون) ثم حاول مجدداً.");
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      haptic.press();
      setRecording(true);
    } catch {
      setError(st("messages.recordFailed"));
    }
  };
  const stopRecording = async (send: boolean) => {
    const seconds = Math.max(1, Math.round((recState.durationMillis ?? 0) / 1000));
    try {
      await recorder.stop();
    } catch {
      /* already stopped */
    }
    setRecording(false);
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    if (!send || !recorder.uri) return;
    await sendAttachment({ voice_seconds: String(seconds) }, { voice: { uri: recorder.uri, type: "audio/mp4", name: "voice.m4a" } });
  };
  useEffect(() => {
    if (recording && (recState.durationMillis ?? 0) >= 120_000) {
      setError(st("messages.recordLimit"));
      void stopRecording(true);
    }
  });

  // A long press on a message: copy, edit or delete your own, report someone else's.
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [attachMenu, setAttachMenu] = useState(false);
  const messageItems = (m: Message): MenuItem[] => {
    const mine = m.sender_id === me;
    const plain = !m.image_path && !m.voice_path && !m.video_path && m.location_lat == null && !m.call_outcome;
    return [
      ...(m.body ? [{ icon: "copy" as const, label: "نسخ النص", onPress: () => void Clipboard.setStringAsync(m.body) }] : []),
      ...(mine && plain && m.body ? [{ icon: "doc" as const, label: st("messages.edit"), onPress: () => setEditing(m) }] : []),
      ...(mine
        ? [
            {
              icon: "trash" as const,
              label: st("messages.delete"),
              tone: "danger" as const,
              onPress: () =>
                Alert.alert(st("messages.deleteTitle"), st("messages.deleteBody"), [
                  { text: st("messages.cancel"), style: "cancel" },
                  {
                    text: st("messages.delete"),
                    style: "destructive",
                    onPress: async () => {
                      const { error: e } = await supabase().rpc("delete_message", { p_message_id: m.id });
                      if (e) return setError(errorText(dbCode(e)));
                      setMessages((prev) => prev?.map((x) => (x.id === m.id ? { ...x, deleted_at: new Date().toISOString() } : x)) ?? prev);
                    },
                  },
                ]),
            },
          ]
        : [{ icon: "flag" as const, label: st("report.open"), tone: "danger" as const, onPress: () => setReporting(m) }]),
    ];
  };

  if (!messages) return <Loading />;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 44 : 0}>
      <FlatList
        data={messages}
        inverted
        keyExtractor={(m) => String(m.id)}
        contentContainerStyle={{ padding: 12, gap: 6 }}
        renderItem={({ item, index }) => {
          const older = messages[index + 1];
          const newDay = !older || formatDay(older.created_at) !== formatDay(item.created_at);
          return (
            <View>
              {newDay ? (
                <View style={{ alignSelf: "center", backgroundColor: colors.surface2, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3, marginVertical: 8 }}>
                  <T muted style={{ fontSize: 12 }}>{formatDay(item.created_at)}</T>
                </View>
              ) : null}
              <Bubble message={item} mine={item.sender_id === me} name={group && item.sender_id !== me ? names[item.sender_id ?? ""] : undefined} onLongPress={() => { if (!item.deleted_at) { haptic.press(); setMenuFor(item); } }} />
            </View>
          );
        }}
        ListEmptyComponent={<T muted style={{ textAlign: "center", padding: 24, transform: [{ scaleY: -1 }] }}>لا رسائل بعد. ابدأ المحادثة.</T>}
      />
      {videoProgress != null ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 8 }} accessibilityLiveRegion="polite">
          <View style={{ flex: 1, gap: 4 }}>
            <T weight="semibold" style={{ fontSize: 13 }}>{st("messages.uploadingVideo")} · {st("messages.uploadPercent", { percent: Math.round(videoProgress * 100) })}</T>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.line, overflow: "hidden" }}>
              <View style={{ width: `${Math.round(videoProgress * 100)}%`, height: 5, backgroundColor: colors.accentText }} />
            </View>
          </View>
          {Platform.OS !== "web" ? (
            <Tap onPress={cancelVideo} accessibilityRole="button" accessibilityLabel={st("messages.removeVideo")} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: `${colors.danger}18`, alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" size={18} color={colors.danger} />
            </Tap>
          ) : null}
        </View>
      ) : null}
      {error ? (
        <View style={{ paddingHorizontal: 12 }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
      {locked ? (
        <View style={{ padding: 14, paddingBottom: 14 + insets.bottom, backgroundColor: colors.surface }}>
          <T muted style={{ textAlign: "center" }}>هذه المحادثة للقراءة فقط.</T>
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 8, paddingBottom: 8 + insets.bottom, backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1 }}>
          {recording ? (
            <>
              <Tap onPress={() => void stopRecording(false)} accessibilityRole="button" accessibilityLabel={st("messages.discardRecording")} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `${colors.danger}18`, alignItems: "center", justifyContent: "center" }}>
                <Icon name="trash" size={22} color={colors.danger} />
              </Tap>
              <View style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: colors.surface2, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16 }} accessibilityLiveRegion="polite">
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger }} />
                <T weight="bold">{st("messages.recording")}</T>
                <T style={{ fontFamily: fonts.score, fontSize: 18, marginStart: "auto" }}>{`${Math.floor((recState.durationMillis ?? 0) / 60000)}:${String(Math.floor(((recState.durationMillis ?? 0) % 60000) / 1000)).padStart(2, "0")}`}</T>
              </View>
              <Tap onPress={() => void stopRecording(true)} feedback="press" accessibilityRole="button" accessibilityLabel={st("messages.sendVoice")} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
                <Icon name="send" size={20} color={colors.accentInk} weight="fill" />
              </Tap>
            </>
          ) : (
          <>
          <Tap
            onPress={() => setAttachMenu(true)}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="إرفاق صورة أو فيديو أو موقع"
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}
          >
            {sending ? <ActivityIndicator color={colors.muted} /> : <Icon name="add" size={24} color={colors.ink} weight="bold" />}
          </Tap>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="اكتب رسالة…"
            placeholderTextColor={colors.faint}
            accessibilityLabel="اكتب رسالة"
            multiline
            maxLength={2000}
            style={{ flex: 1, maxHeight: 140, minHeight: 44, borderRadius: 22, backgroundColor: colors.surface2, color: colors.ink, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
          />
          {text.trim() || Platform.OS === "web" ? (
            <Tap
              onPress={send}
              disabled={!text.trim() || sending}
              feedback="press"
              accessibilityRole="button"
              accessibilityLabel="إرسال"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
            >
              {/* The arrow points the way the text runs. */}
              <Icon name="send" size={20} color={colors.accentInk} weight="fill" />
            </Tap>
          ) : (
            <Tap onPress={() => void startRecording()} disabled={sending} feedback="press" accessibilityRole="button" accessibilityLabel={st("messages.record")} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
              <Icon name="mic" size={22} color={colors.accentInk} weight="fill" />
            </Tap>
          )}
          </>
          )}
        </View>
      )}
      {attachMenu ? (
        <Menu
          title="إرسال"
          items={[
            { icon: "picture", label: "صورة من المعرض", onPress: () => void sendPicture("library") },
            { icon: "camera", label: "التقاط صورة", onPress: () => void sendPicture("camera") },
            { icon: "play", label: "فيديو من المعرض", hint: "حتى 50 ميغابايت", onPress: () => void sendVideoFrom("library") },
            { icon: "camera", label: "تصوير فيديو", onPress: () => void sendVideoFrom("camera") },
            { icon: "venue", label: st("messages.shareLocation"), onPress: () => void sendLocation() },
          ]}
          onClose={() => setAttachMenu(false)}
        />
      ) : null}
      {menuFor ? <Menu title={menuFor.body ? menuFor.body.slice(0, 60) : st("messages.options")} items={messageItems(menuFor)} onClose={() => setMenuFor(null)} /> : null}
      {editing ? (
        <PromptSheet
          title={st("messages.edit")}
          label={st("messages.editLabel")}
          initial={editing.body}
          maxLength={2000}
          saveLabel={st("messages.save")}
          onSave={async (v) => {
            if (!v || v === editing.body) return;
            const { error: e } = await supabase().rpc("edit_message", { p_message_id: editing.id, p_body: v });
            if (e) return setError(errorText(dbCode(e)));
            setMessages((prev) => prev?.map((x) => (x.id === editing.id ? { ...x, body: v } : x)) ?? prev);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {reporting ? <ReportSheet target="message" id={String(reporting.id)} onClose={() => setReporting(null)} /> : null}
    </KeyboardAvoidingView>
  );
}

function Bubble({ message: m, mine, name, onLongPress }: { message: Message; mine: boolean; name?: string; onLongPress: () => void }) {
  const colors = useColors();
  const content = m.deleted_at ? (
    <T muted style={{ fontStyle: "italic" }}>حُذفت هذه الرسالة</T>
  ) : m.call_outcome ? (
    <T>📞 مكالمة صوتية</T>
  ) : m.location_lat != null && m.location_lng != null ? (
    <Place lat={m.location_lat} lng={m.location_lng} />
  ) : m.voice_path ? (
    m.voice_url ? <Voice uri={m.voice_url} /> : <T>🎤 رسالة صوتية</T>
  ) : m.video_path ? (
    <>
      {m.video_url ? <Video uri={m.video_url} poster={m.poster_url} /> : <T>🎥 فيديو</T>}
      {m.body ? <T selectable>{m.body}</T> : null}
    </>
  ) : (
    <>
      {m.image_url ? (
        <Pressable onPress={() => openImage(m.image_url)} accessibilityRole="button" accessibilityLabel="عرض الصورة">
          <Image source={m.image_url} style={{ width: 220, height: 220, borderRadius: 12 }} contentFit="cover" accessibilityLabel="صورة" />
        </Pressable>
      ) : m.image_path ? <T>📷 صورة</T> : null}
      {m.body ? <T selectable>{m.body}</T> : null}
    </>
  );
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={350} style={{ alignSelf: mine ? "flex-start" : "flex-end", maxWidth: "82%" }} accessibilityHint={st("messages.options")}>
      <View style={{ backgroundColor: mine ? colors.mine : colors.surface2, borderRadius: 20, borderBottomLeftRadius: mine ? 6 : 20, borderBottomRightRadius: mine ? 20 : 6, paddingHorizontal: 12, paddingVertical: 8, gap: 4 }}>
        {name ? <T weight="semibold" style={{ color: colors.accentText, fontSize: 13 }}>{name}</T> : null}
        {content}
        <T style={{ fontSize: 11, color: colors.faint, alignSelf: "flex-end" }}>{formatTime(m.created_at)}</T>
      </View>
    </Pressable>
  );
}

/** A shared location: opens in the phone's maps app. */
function Place({ lat, lng }: { lat: number; lng: number }) {
  const colors = useColors();
  const open = () => {
    const url = Platform.select({ ios: `maps:0,0?q=${lat},${lng}`, android: `geo:${lat},${lng}?q=${lat},${lng}`, default: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` });
    void Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`));
  };
  return (
    <Pressable onPress={open} accessibilityRole="link" accessibilityLabel="فتح الموقع في الخرائط" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
        <Icon name="venue" size={20} color={colors.accentInk} weight="fill" />
      </View>
      <View>
        <T weight="semibold">موقع</T>
        <T muted style={{ fontSize: 12 }}>افتحه في الخرائط</T>
      </View>
    </Pressable>
  );
}


