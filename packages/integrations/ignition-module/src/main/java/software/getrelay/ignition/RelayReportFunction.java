package software.getrelay.ignition;

import com.inductiveautomation.ignition.common.script.builtin.KeywordArgs;
import com.inductiveautomation.ignition.common.script.hints.ScriptArg;
import com.inductiveautomation.ignition.common.script.hints.ScriptFunction;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Relay scripting functions exposed to Ignition's Python scripting engine
 * as system.relay.report(title, category, ...).
 *
 * Usage in Ignition script console or tag change scripts:
 *
 *   system.relay.report(
 *       title="Conveyor belt fault",
 *       category="EQUIPMENT_BREAKDOWN",
 *       priority="HIGH",
 *       stationId="Line3-Conv1"
 *   )
 *
 * Configuration:
 *   - Set the device token in Gateway Settings → Relay → Device Token
 *   - Or pass deviceToken parameter per-call (not recommended — use gateway setting)
 *
 * IMPORTANT: This function is for issue reporting only.
 * It is NOT an emergency notification system, safety interlock,
 * or replacement for required industrial safety equipment.
 */
public class RelayReportFunction {

    private final RelayGatewayHook hook;

    public RelayReportFunction(RelayGatewayHook hook) {
        this.hook = hook;
    }

    @ScriptFunction(docBundlePrefix = "relay")
    @KeywordArgs(names = {
        "title", "category", "priority", "description",
        "stationId", "locationId", "departmentId", "idempotencyKey",
        "deviceToken", "apiUrl"
    }, types = {
        String.class, String.class, String.class, String.class,
        String.class, String.class, String.class, String.class,
        String.class, String.class
    })
    public Object report(Object[] args) throws Exception {
        String title          = args.length > 0 && args[0] != null ? args[0].toString() : "";
        String category       = args.length > 1 && args[1] != null ? args[1].toString() : "GENERAL";
        String priority       = args.length > 2 && args[2] != null ? args[2].toString() : "MEDIUM";
        String description    = args.length > 3 && args[3] != null ? args[3].toString() : "";
        String stationId      = args.length > 4 && args[4] != null ? args[4].toString() : "";
        String locationId     = args.length > 5 && args[5] != null ? args[5].toString() : "";
        String departmentId   = args.length > 6 && args[6] != null ? args[6].toString() : "";
        String idempotencyKey = args.length > 7 && args[7] != null ? args[7].toString() : "";
        String tokenOverride  = args.length > 8 && args[8] != null ? args[8].toString() : "";
        String apiUrlOverride = args.length > 9 && args[9] != null ? args[9].toString() : "";

        if (title.isEmpty()) {
            throw new IllegalArgumentException("title is required");
        }

        String token  = tokenOverride.isEmpty()  ? hook.getDeviceToken() : tokenOverride;
        String apiUrl = apiUrlOverride.isEmpty()  ? hook.getApiUrl()      : apiUrlOverride;

        if (token == null || token.isEmpty()) {
            throw new IllegalStateException("Relay device token not configured. Set it in Gateway Settings → Relay.");
        }

        if (idempotencyKey.isEmpty()) {
            idempotencyKey = "ignition-" + UUID.randomUUID();
        }

        // Build JSON payload
        StringBuilder json = new StringBuilder("{");
        appendString(json, "title", title); json.append(",");
        appendString(json, "category", category); json.append(",");
        appendString(json, "priority", priority);
        if (!description.isEmpty()) { json.append(","); appendString(json, "description", description); }
        if (!stationId.isEmpty())   { json.append(","); appendString(json, "stationId",   stationId);   }
        if (!locationId.isEmpty())  { json.append(","); appendString(json, "locationId",  locationId);  }
        if (!departmentId.isEmpty()){ json.append(","); appendString(json, "departmentId",departmentId);}
        json.append("}");

        byte[] body = json.toString().getBytes(StandardCharsets.UTF_8);

        URL url = new URL(apiUrl + "/api/ext/v1/report");
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Idempotency-Key", idempotencyKey);
        conn.setConnectTimeout(10_000);
        conn.setReadTimeout(15_000);
        conn.setDoOutput(true);

        try (OutputStream os = conn.getOutputStream()) {
            os.write(body);
        }

        int status = conn.getResponseCode();
        if (status == 201 || status == 200) {
            // Parse issueId from response
            byte[] resp = conn.getInputStream().readAllBytes();
            String respStr = new String(resp, StandardCharsets.UTF_8);
            String issueId = extractJsonString(respStr, "issueId");
            return issueId != null ? issueId : "";
        } else {
            byte[] err = conn.getErrorStream() != null ? conn.getErrorStream().readAllBytes() : new byte[0];
            throw new RuntimeException("Relay API error " + status + ": " + new String(err, StandardCharsets.UTF_8));
        }
    }

    private static void appendString(StringBuilder sb, String key, String value) {
        sb.append("\"").append(escape(key)).append("\":\"").append(escape(value)).append("\"");
    }

    private static String escape(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "\\r");
    }

    private static String extractJsonString(String json, String key) {
        String search = "\"" + key + "\":\"";
        int start = json.indexOf(search);
        if (start < 0) return null;
        start += search.length();
        int end = json.indexOf("\"", start);
        return end > start ? json.substring(start, end) : null;
    }
}
