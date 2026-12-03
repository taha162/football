import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold, useFonts } from "@expo-google-fonts/cairo";
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from "@expo-google-fonts/barlow-condensed";
import { loadConfig } from "../src/lib/config";
import { initSupabase } from "../src/lib/supabase";
import { AuthProvider } from "../src/lib/auth";
import { CallProvider } from "../src/lib/calls";
import { CallScreen } from "../src/ui/call-screen";
import { ImageViewerHost } from "../src/ui/image-viewer";
import { screenFor } from "../src/lib/push";
import { Button, Empty, T } from "../src/ui/kit";
import { fonts, ThemeProvider, useColors } from "../src/ui/theme";

void SplashScreen.preventAutoHideAsync();
// The phones run right to left (app.config.ts: forcesRTL); a browser preview of the screens does too.
if (Platform.OS === "web" && typeof document !== "undefined") document.documentElement.dir = "rtl";

/** Opens the screen a tapped notification is about (also when it opened the app). */
function useNotificationTaps() {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS === "web") return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification.request.content.data as { href?: unknown } | undefined;
      const screen = screenFor(data?.href);
      if (screen) router.push(screen as never);
    };
    void Notifications.getLastNotificationResponseAsync().then(open);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <Root />
    </ThemeProvider>
  );
}

function Root() {
  const colors = useColors();
  const [fontsLoaded] = useFonts({ Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold, BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const [state, setState] = useState<"loading" | "ready" | "offline">("loading");

  const start = () => {
    setState("loading");
    void loadConfig().then((config) => {
      if (!config) return setState("offline");
      initSupabase(config);
      setState("ready");
    });
  };
  useEffect(start, []);
  useEffect(() => {
    if (fontsLoaded && state !== "loading") void SplashScreen.hideAsync();
  }, [fontsLoaded, state]);

  if (!fontsLoaded || state === "loading") return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (state === "offline") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Empty title="لا يوجد اتصال بالإنترنت">
          <T muted style={{ textAlign: "center" }}>تحقّق من الواي فاي أو بيانات الهاتف، ثم أعد المحاولة.</T>
          <Button label="إعادة المحاولة" onPress={start} />
        </Empty>
      </View>
    );
  }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <CallProvider>
            <StatusBar style={colors.scheme === "dark" ? "light" : "dark"} />
            <Routes />
            <CallScreen />
            <ImageViewerHost />
          </CallProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Routes() {
  const colors = useColors();
  useNotificationTaps();
  return (
    <Stack
      screenOptions={{
        // The header melts into the page: same colour, no line under it.
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17 },
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: "minimal",
        // iPhones push screens their own way (and zoom from a card where one opens it);
        // on Android a page slides in from the side the text starts on, as on iPhone.
        animation: Platform.OS === "android" ? "ios_from_left" : "default",
        gestureEnabled: true,
        fullScreenGestureEnabled: true,
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      <Stack.Screen name="second-step" options={{ title: "رمز التحقق" }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="match/[id]" options={{ title: "", headerTransparent: true, headerTintColor: "#ffffff", headerStyle: { backgroundColor: "transparent" } }} />
      <Stack.Screen name="venue/[id]" options={{ title: "", headerTransparent: true, headerTintColor: "#ffffff", headerStyle: { backgroundColor: "transparent" } }} />
      <Stack.Screen name="chat/[id]" options={{ title: "" }} />
      <Stack.Screen name="delete-account" options={{ title: "حذف الحساب" }} />
      <Stack.Screen name="book/[venue]" options={{ title: "الحجز" }} />
      <Stack.Screen name="sign-up" options={{ title: "حساب جديد" }} />
      <Stack.Screen name="verify-whatsapp" options={{ title: "التحقق بواتساب" }} />
      <Stack.Screen name="verify-email" options={{ title: "الرمز" }} />
      <Stack.Screen name="forgot" options={{ title: "نسيت كلمة المرور" }} />
      <Stack.Screen name="new-password" options={{ title: "كلمة مرور جديدة", headerBackVisible: false }} />
      <Stack.Screen name="onboarding" options={{ title: "ملفك" }} />
      <Stack.Screen name="legal/[page]" options={{ title: "" }} />
      <Stack.Screen name="friends" options={{ title: "الأصدقاء" }} />
      <Stack.Screen name="new-match" options={{ title: "مباراة جديدة" }} />
      <Stack.Screen name="settings" options={{ title: "الإعدادات" }} />
      <Stack.Screen name="player/[id]" options={{ title: "" }} />
      <Stack.Screen name="bookings" options={{ title: "حجوزاتي" }} />
      <Stack.Screen name="notifications" options={{ title: "الإشعارات" }} />
      <Stack.Screen name="my-matches" options={{ title: "مبارياتي" }} />
      <Stack.Screen name="match-edit/[id]" options={{ title: "تعديل المباراة" }} />
      <Stack.Screen name="match-review/[id]" options={{ title: "قيّم المباراة" }} />
      <Stack.Screen name="venue-review/[id]" options={{ title: "قيّم الملعب" }} />
      <Stack.Screen name="teams" options={{ title: "الفرق" }} />
      <Stack.Screen name="team/[id]" options={{ title: "" }} />
      <Stack.Screen name="team-new" options={{ title: "فريق جديد" }} />
      <Stack.Screen name="team-manage/[id]" options={{ title: "إدارة الفريق" }} />
      <Stack.Screen name="opponents" options={{ title: "ابحث عن منافس" }} />
      <Stack.Screen name="recruitment" options={{ title: "فرق تستقطب لاعبين" }} />
      <Stack.Screen name="tournaments" options={{ title: "البطولات" }} />
      <Stack.Screen name="tournament/[id]" options={{ title: "" }} />
      <Stack.Screen name="tournament-new" options={{ title: "بطولة جديدة" }} />
      <Stack.Screen name="tournament-manage/[id]" options={{ title: "إدارة البطولة" }} />
      <Stack.Screen name="group-new" options={{ title: "مجموعة جديدة" }} />
      <Stack.Screen name="group/[id]" options={{ title: "" }} />
      <Stack.Screen name="security" options={{ title: "الأمان" }} />
      <Stack.Screen name="manage/index" options={{ title: "لوحة الملعب" }} />
      <Stack.Screen name="manage/venue-new" options={{ title: "أضف ملعباً" }} />
      <Stack.Screen name="manage/venue/[id]" options={{ title: "" }} />
      <Stack.Screen name="manage/tournaments" options={{ title: "" }} />
      <Stack.Screen name="account-contact" options={{ title: "البريد ورقم الهاتف" }} />
      <Stack.Screen name="admin/index" options={{ title: "لوحة الإدارة" }} />
      <Stack.Screen name="admin/[section]" options={{ title: "لوحة الإدارة" }} />
    </Stack>
  );
}
