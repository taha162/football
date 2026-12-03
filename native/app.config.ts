import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";

/**
 * «الملعب» as a native app (README.md). The same id as the store listing
 * (com.almalab.app). The site's address is the only setting: the database's
 * public address and key come from the site when the app opens
 * (/api/app/config), so a change there needs no new app in the stores.
 * - APP_SITE_URL: another site (a preview) for a test build.
 * - google-services.json (Firebase, Android notifications): added by the build
 *   when saved as a secret; without it the app works without notifications.
 * - IOS_SIDELOAD=1: an unsigned iPhone build (.ipa) that each person signs
 *   with their own Apple ID (Sideloadly, AltStore). Such a signature can't
 *   carry notifications, so the build leaves them out.
 */
const googleServices = existsSync("./google-services.json");
const sideload = process.env.IOS_SIDELOAD === "1";

const config: ExpoConfig = {
  name: "الملعب",
  slug: "al-malab",
  scheme: "almalab",
  version: process.env.APP_VERSION_NAME || "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  // Light, dark, or as the phone is (the member chooses in «حسابي»).
  userInterfaceStyle: "automatic",
  backgroundColor: "#f4f7f1",
  ios: {
    bundleIdentifier: process.env.APP_ID || "com.almalab.app",
    // Each upload to the stores needs a higher number (the build's run number on GitHub).
    buildNumber: process.env.APP_VERSION_CODE || "1",
    supportsTablet: false,
    infoPlist: {
      CFBundleDevelopmentRegion: "ar",
      NSCameraUsageDescription: "لالتقاط صورة ترسلها في المحادثة، أو لصورتك الشخصية.",
      NSPhotoLibraryUsageDescription: "لاختيار صورة من هاتفك لإرسالها أو لصورتك الشخصية.",
      NSMicrophoneUsageDescription: "للرسائل الصوتية والمكالمات مع اللاعبين.",
      NSLocationWhenInUseUsageDescription: "لإرسال موقعك في المحادثة حين تختار ذلك.",
      ITSAppUsesNonExemptEncryption: false,
      // A voice call goes on while the screen is locked or another app is open.
      // `audio` keeps the audio stream playing; `voip` keeps the WebRTC connection's
      // network sockets alive so the call doesn't drop when the member looks at
      // another app and comes back.
      UIBackgroundModes: ["audio", "voip"],
    },
    entitlements: sideload ? {} : { "aps-environment": "production" },
  },
  android: {
    package: process.env.APP_ID || "com.almalab.app",
    versionCode: Number(process.env.APP_VERSION_CODE || 1),
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-foreground.png",
      backgroundImage: "./assets/adaptive-background.png",
      backgroundColor: "#baff1b",
    },
    allowBackup: false,
    permissions: ["POST_NOTIFICATIONS"],
    // Added by default but never used: Google Play asks to justify each one.
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"],
    ...(googleServices ? { googleServicesFile: "./google-services.json" } : {}),
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-font",
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 160, backgroundColor: "#f4f7f1", dark: { image: "./assets/splash-icon.png", backgroundColor: "#0a0e0b" } }],
    "expo-image",
    "expo-web-browser",
    "expo-localization",
    // A self-signed iPhone build has no notifications entitlement (it couldn't be signed with one).
    ["expo-notifications", { color: "#baff1b", enableRemoteNotifications: !sideload }],
    // Asked for at the moment of use only (a picture to send, or the member's own).
    ["expo-image-picker", { photosPermission: "لاختيار صورة من هاتفك لإرسالها أو لصورتك الشخصية.", cameraPermission: "لالتقاط صورة ترسلها في المحادثة، أو لصورتك الشخصية." }],
    ["expo-location", { locationWhenInUsePermission: "لإرسال موقعك في المحادثة حين تختار ذلك." }],
    // Voice notes: recorded in a conversation (the microphone is asked for then) and played.
    ["expo-audio", { microphonePermission: "لتسجيل الرسائل الصوتية في المحادثات.", recordAudioAndroid: true }],
    "expo-video",
    // Voice calls (WebRTC, as on the site): the microphone is asked for when a call starts or is answered.
    ["@config-plugins/react-native-webrtc", { microphonePermission: "للرسائل الصوتية والمكالمات مع اللاعبين.", cameraPermission: "لالتقاط صورة ترسلها في المحادثة، أو لصورتك الشخصية." }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    siteUrl: (process.env.APP_SITE_URL || "https://al-malab.vercel.app").replace(/\/+$/, ""),
    // Arabic only: the layout is right to left on every phone.
    supportsRTL: true,
    forcesRTL: true,
    // Notifications on Android need google-services.json in the build.
    androidPush: googleServices,
    // A self-signed iPhone build can't receive notifications: it doesn't ask for them.
    iosPush: !sideload,
  },
};

export default config;
