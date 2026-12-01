# Relay Android SDK

Integrates Relay industrial reporting into Android-based HMI kiosks and tablets.

**Compatible:** Android API 21+ (Android 5.0 Lollipop and later)  
**Dependencies:** None — uses only Android framework classes (no Retrofit, OkHttp, or third-party libraries)  
**Validation status:** Source only. Requires Android Studio build and device/emulator testing. No physical hardware validation has been performed.

---

## Included files

| File | Purpose |
|---|---|
| `RelayClient.java` | HTTP client — posts requests to Relay Cloud or Edge Gateway |
| `RelayAndonButton.java` | Drop-in XML widget for one-touch Andon buttons |

---

## Quick start

### 1. Add to your Android project

Copy both `.java` files into your project under the `software.getrelay.android` package, or build the library AAR:

```bash
./gradlew assembleRelease
# Output: build/outputs/aar/relay-android-sdk-release.aar
```

Add the AAR to your app's `build.gradle`:
```groovy
dependencies {
    implementation files('libs/relay-android-sdk-release.aar')
}
```

### 2. Add network permission

In `AndroidManifest.xml`:
```xml
<uses-permission android:name="android.permission.INTERNET" />
```

### 3. Initialize the client

```java
// In your Activity or Application class:
RelayClient relay = new RelayClient(context, "your-device-token");

// With custom API URL (e.g. for Edge Gateway on local network):
RelayClient relay = new RelayClient(context, "your-token", "http://192.168.1.100:3000");
```

Get your device token from **Relay Admin → Settings → External Devices**.

---

## Programmatic reporting

```java
// Report with callback
relay.report("machine_down", "Line 3", "Bearing noise", new RelayClient.ReportCallback() {
    @Override public void onSuccess() {
        // Update UI — called on main thread
        statusLabel.setText("Request sent");
    }
    @Override public void onFailure(String message) {
        Toast.makeText(this, "Failed: " + message, Toast.LENGTH_LONG).show();
    }
});

// Fire-and-forget (no callback)
relay.report("safety", "Press 7");
```

**Valid categories:** `machine_down`, `maintenance`, `quality`, `materials`, `supervisor`, `safety`, `general`

---

## Andon button widget

Add one-touch request buttons to any XML layout:

```xml
<!-- res/layout/activity_main.xml -->
<LinearLayout ...>

    <software.getrelay.android.RelayAndonButton
        android:id="@+id/btnMachineDown"
        android:layout_width="160dp"
        android:layout_height="80dp"
        android:layout_margin="8dp" />

    <software.getrelay.android.RelayAndonButton
        android:id="@+id/btnMaintenance"
        android:layout_width="160dp"
        android:layout_height="80dp"
        android:layout_margin="8dp" />

</LinearLayout>
```

```java
// In Activity.onCreate():
RelayClient relay = new RelayClient(this, "your-device-token");

RelayAndonButton btnMachineDown = findViewById(R.id.btnMachineDown);
btnMachineDown.setup(relay, "machine_down", "Line 3", "Machine Down");

RelayAndonButton btnMaintenance = findViewById(R.id.btnMaintenance);
btnMaintenance.setup(relay, "maintenance", "Line 3", "Maintenance");
```

The button handles: spinner during send, green flash on success, red flash on failure, 3-second cooldown to prevent duplicate submissions.

---

## Network topology

| Deployment | `apiUrl` |
|---|---|
| Cloud-only (direct to Relay) | `https://app.getrelay.software` (default) |
| On-premises Edge Gateway | `http://192.168.x.x:3000` (LAN address) |
| Edge Gateway + cloud fallback | Use Edge Gateway URL; it handles fallback internally |

For industrial environments without reliable internet, install the Relay Edge Gateway on the LAN and point this SDK at the gateway's local address. The gateway queues and retries cloud delivery during outages.

---

## Validation status

- Source code provided; no AAR binary is pre-built.
- Build requires Android Studio (Arctic Fox or later) or the Gradle command line.
- API integration has been designed to match the Relay External Device API; endpoint testing has not been performed from an Android device.
- Physical device testing (ruggedized Android kiosk, tablet, or HMI) has not been performed.
