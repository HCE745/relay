package io.getrelay.app.scanner;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.IntentFilter;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.os.Build;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.Charset;
import java.util.Arrays;
import java.util.Locale;

/**
 * NfcScannerPlugin — Capacitor plugin for Android NFC tag reading.
 *
 * Uses NfcAdapter.enableForegroundDispatch to claim the NFC reader in the foreground.
 * When the app is active, NFC tag presentations are delivered to this plugin,
 * which extracts the credential value and emits a "scan" event on the Capacitor bridge.
 * The native-scanner-bridge.ts file registers a listener that forwards scan events to ScannerBus.
 *
 * Supported tag/credential formats:
 *   1. NDEF Text record (RFC 5646) — plaintext credential value
 *   2. NDEF URI record — the URI path component after the last "/" is used as the value
 *   3. NDEF MIME record (application/x-relay-credential) — raw payload as UTF-8 string
 *   4. Raw UID fallback — if no NDEF payload is readable, the tag UID is used as a hex string
 *      (suitable for THIRD_PARTY badge enrollment by UID)
 *
 * Integration notes:
 *   - NFC permissions: ACCESS_FINE_LOCATION is NOT required for tag reading.
 *     Only android.permission.NFC is needed (declared in AndroidManifest.xml).
 *   - This plugin does NOT perform MIFARE Classic sector authentication, DESFire
 *     application selection, or any proprietary NFC reader SDK calls.
 *     Those integrations require vendor SDKs not included in this project.
 *   - ACR122U, rf IDEAS, ELATEC, and similar USB HID readers appear to the OS as
 *     keyboard devices. Their output is handled by the existing ScannerBus keyboard-wedge
 *     detector (scanner-bus.ts), NOT by this plugin.
 *   - This plugin handles native Android NFC (phone's built-in NFC reader only).
 *   - For external Bluetooth NFC readers (e.g. Socket Mobile), the reader's keyboard
 *     emulation mode routes through ScannerBus; NFC mode requires a vendor BLE SDK.
 *
 * IMPORTANT: This plugin reads credential tokens for employee authentication.
 * It does not access cardholder financial data, medical records, or any NFC
 * payload beyond the extracted credential string.
 */
@CapacitorPlugin(name = "NfcScanner")
public class NfcScannerPlugin extends Plugin {

    private static final String TAG = "NfcScannerPlugin";
    private static final String RELAY_MIME_TYPE = "application/x-relay-credential";

    private NfcAdapter nfcAdapter;
    private PendingIntent pendingIntent;
    private boolean foregroundEnabled = false;

    @Override
    public void load() {
        Activity activity = getActivity();
        if (activity == null) return;

        nfcAdapter = NfcAdapter.getDefaultAdapter(activity.getApplicationContext());
        if (nfcAdapter == null) {
            Log.i(TAG, "NFC not available on this device");
            return;
        }

        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? PendingIntent.FLAG_MUTABLE
            : 0;

        Intent nfcIntent = new Intent(activity, activity.getClass())
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        pendingIntent = PendingIntent.getActivity(activity, 0, nfcIntent, flags);
    }

    @Override
    protected void handleOnResume() {
        enableForegroundDispatch();
    }

    @Override
    protected void handleOnPause() {
        disableForegroundDispatch();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        processNfcIntent(intent);
    }

    private void enableForegroundDispatch() {
        if (nfcAdapter == null || foregroundEnabled) return;
        Activity activity = getActivity();
        if (activity == null) return;

        IntentFilter ndef      = new IntentFilter(NfcAdapter.ACTION_NDEF_DISCOVERED);
        IntentFilter tagDetect = new IntentFilter(NfcAdapter.ACTION_TAG_DISCOVERED);
        IntentFilter techDetect = new IntentFilter(NfcAdapter.ACTION_TECH_DISCOVERED);

        try {
            ndef.addDataType("*/*");
        } catch (IntentFilter.MalformedMimeTypeException e) {
            Log.w(TAG, "MIME filter setup failed", e);
        }

        IntentFilter[] filters = { ndef, tagDetect, techDetect };
        String[][] techLists   = { { Ndef.class.getName() } };

        try {
            nfcAdapter.enableForegroundDispatch(activity, pendingIntent, filters, techLists);
            foregroundEnabled = true;
        } catch (Exception e) {
            Log.w(TAG, "enableForegroundDispatch failed", e);
        }
    }

    private void disableForegroundDispatch() {
        if (nfcAdapter == null || !foregroundEnabled) return;
        Activity activity = getActivity();
        if (activity == null) return;
        try {
            nfcAdapter.disableForegroundDispatch(activity);
            foregroundEnabled = false;
        } catch (Exception e) {
            Log.w(TAG, "disableForegroundDispatch failed", e);
        }
    }

    private void processNfcIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        String value = null;
        String source = "NFC";

        if (NfcAdapter.ACTION_NDEF_DISCOVERED.equals(action) ||
            NfcAdapter.ACTION_TECH_DISCOVERED.equals(action)) {
            // Try to extract NDEF payload
            android.os.Parcelable[] rawMsgs = intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES);
            if (rawMsgs != null && rawMsgs.length > 0) {
                NdefMessage msg = (NdefMessage) rawMsgs[0];
                value = extractCredentialFromNdef(msg);
            }
        }

        if (value == null) {
            // Fall back to raw tag UID
            Tag tag = intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
            if (tag != null) {
                byte[] uid = tag.getId();
                if (uid != null && uid.length > 0) {
                    StringBuilder sb = new StringBuilder();
                    for (byte b : uid) {
                        sb.append(String.format(Locale.US, "%02X", b));
                    }
                    value = sb.toString();
                    source = "NFC_UID";
                }
            }
        }

        if (value == null || value.isEmpty()) return;

        JSObject data = new JSObject();
        data.put("value", value);
        data.put("source", source);
        data.put("labelType", "NFC");
        notifyListeners("scan", data);
        Log.d(TAG, "NFC scan emitted: source=" + source + " length=" + value.length());
    }

    /**
     * Extract a credential string from an NDEF message.
     * Returns null if no supported record type is found.
     */
    private String extractCredentialFromNdef(NdefMessage msg) {
        for (NdefRecord record : msg.getRecords()) {
            short tnf  = record.getTnf();
            byte[] type = record.getType();
            byte[] payload = record.getPayload();

            // Well-known Text record (TNF=1, type="T")
            if (tnf == NdefRecord.TNF_WELL_KNOWN &&
                Arrays.equals(type, NdefRecord.RTD_TEXT) &&
                payload.length > 0) {
                int langLen = payload[0] & 0x3F;
                String text = new String(payload, 1 + langLen, payload.length - 1 - langLen, Charset.forName("UTF-8")).trim();
                if (!text.isEmpty()) return text;
            }

            // Well-known URI record (TNF=1, type="U") — use path after last "/"
            if (tnf == NdefRecord.TNF_WELL_KNOWN &&
                Arrays.equals(type, NdefRecord.RTD_URI) &&
                payload.length > 1) {
                // payload[0] is the URI identifier code
                String uri = uriPrefix(payload[0]) + new String(payload, 1, payload.length - 1, Charset.forName("UTF-8"));
                int slash = uri.lastIndexOf('/');
                String val = slash >= 0 && slash < uri.length() - 1 ? uri.substring(slash + 1) : uri;
                if (!val.isEmpty()) return val.trim();
            }

            // MIME record matching our proprietary type
            if (tnf == NdefRecord.TNF_MIME_MEDIA &&
                new String(type, Charset.forName("UTF-8")).equalsIgnoreCase(RELAY_MIME_TYPE) &&
                payload.length > 0) {
                return new String(payload, Charset.forName("UTF-8")).trim();
            }
        }
        return null;
    }

    /** Map NFC Forum URI identifier codes to string prefixes (RFC 5646). */
    private static String uriPrefix(byte code) {
        switch (code & 0xFF) {
            case 0x01: return "http://www.";
            case 0x02: return "https://www.";
            case 0x03: return "http://";
            case 0x04: return "https://";
            default:   return "";
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", nfcAdapter != null && nfcAdapter.isEnabled());
        call.resolve(ret);
    }
}
