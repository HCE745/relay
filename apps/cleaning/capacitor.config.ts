import { CapacitorConfig } from "@capacitor/cli"

// CleanWare Android shell (Capacitor). The native app loads the LIVE production
// web app in a WebView via server.url, so every web deployment is reflected in the
// app with no new Play Store build — and no business logic is duplicated natively.
// Native plugins (Camera, Status bar, Network, Push) bridge device capabilities.
const config: CapacitorConfig = {
  appId: "software.cleanware.app",
  appName: "CleanWare",
  // Fallback bundle; unused while server.url is set, but required by Capacitor.
  webDir: "out",
  server: {
    url: "https://app.cleanware.software",
    cleartext: false,
  },
  plugins: {
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0f766e",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
}

export default config
