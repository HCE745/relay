package software.getrelay.android;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Relay Android SDK — industrial kiosk and tablet integration.
 *
 * Usage:
 *   RelayClient relay = new RelayClient(context, "your-device-token");
 *   relay.report("machine_down", "Line 3", "Bearing noise", null);
 *
 * Thread safety: all network calls run on a background thread; callbacks are
 * delivered on the main (UI) thread.
 *
 * Compatible: Android API 21+ (Android 5.0 Lollipop)
 * Dependencies: none — uses only Android framework classes (no Retrofit, OkHttp)
 */
public class RelayClient {

    private static final String TAG = "RelayClient";
    private static final String DEFAULT_API_URL = "https://app.getrelay.software";
    private static final int TIMEOUT_MS = 15_000;

    private final String deviceToken;
    private final String apiUrl;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // ── Constructors ──────────────────────────────────────────────────────────

    public RelayClient(Context context, String deviceToken) {
        this(context, deviceToken, DEFAULT_API_URL);
    }

    public RelayClient(Context context, String deviceToken, String apiUrl) {
        if (deviceToken == null || deviceToken.trim().isEmpty()) {
            throw new IllegalArgumentException("deviceToken must not be empty");
        }
        this.deviceToken = deviceToken.trim();
        this.apiUrl      = (apiUrl == null || apiUrl.trim().isEmpty()) ? DEFAULT_API_URL : apiUrl.trim();
    }

    // ── Public API ────────────────────────────────────────────────────────────

    /**
     * Report an issue to Relay Cloud.
     *
     * @param category  One of: machine_down, maintenance, quality, materials, supervisor, safety, general
     * @param machine   Machine or station name (displayed in Relay notification)
     * @param note      Optional free-text note (may be null or empty)
     * @param callback  Optional result callback (may be null); delivered on main thread
     */
    public void report(String category, String machine, String note, ReportCallback callback) {
        final String idempotencyKey = "android-" + UUID.randomUUID();
        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("category", category != null ? category : "general");
                body.put("source",   "android");
                body.put("machine",  machine  != null ? machine  : "");
                if (note != null && !note.trim().isEmpty()) {
                    body.put("note", note.trim());
                }

                String endpoint = apiUrl.replaceAll("/+$", "") + "/api/ext/v1/report";
                URL url = new java.net.URI(endpoint).toURL();
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Authorization", "Bearer " + deviceToken);
                conn.setRequestProperty("Idempotency-Key", idempotencyKey);
                conn.setConnectTimeout(TIMEOUT_MS);
                conn.setReadTimeout(TIMEOUT_MS);
                conn.setDoOutput(true);

                byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(payload);
                }

                int code = conn.getResponseCode();
                if (code == 200 || code == 201) {
                    Log.i(TAG, "Report submitted: [" + category + "] machine=" + machine);
                    deliverSuccess(callback);
                } else {
                    Log.w(TAG, "Report failed: HTTP " + code);
                    deliverFailure(callback, "HTTP " + code);
                }
                conn.disconnect();
            } catch (Exception e) {
                Log.e(TAG, "Report error", e);
                deliverFailure(callback, e.getMessage());
            }
        });
    }

    /**
     * Convenience: report with no note and no callback.
     */
    public void report(String category, String machine) {
        report(category, machine, null, null);
    }

    // ── Callback ──────────────────────────────────────────────────────────────

    public interface ReportCallback {
        void onSuccess();
        void onFailure(String message);
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    private void deliverSuccess(ReportCallback callback) {
        if (callback != null) {
            mainHandler.post(callback::onSuccess);
        }
    }

    private void deliverFailure(ReportCallback callback, String msg) {
        if (callback != null) {
            mainHandler.post(() -> callback.onFailure(msg));
        }
    }
}
