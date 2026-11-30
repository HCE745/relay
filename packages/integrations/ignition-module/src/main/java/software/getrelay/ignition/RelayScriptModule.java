package software.getrelay.ignition;

/**
 * Script module registered as "system.relay" in the Ignition scripting namespace.
 *
 * Usage in Ignition Script Console, tag change scripts, or expression functions:
 *
 *   # Report an equipment breakdown
 *   issueId = system.relay.report(
 *       title="Conveyor belt fault — Line 3",
 *       category="EQUIPMENT_BREAKDOWN",
 *       priority="HIGH",
 *       stationId="Line3-Conv1"
 *   )
 *
 *   # Report from a tag change event (uses tag name as station context)
 *   if currentValue.value == True:
 *       system.relay.reportFromTag(
 *           tag="[default]Factory/Line3/FaultBit",
 *           category="EQUIPMENT_BREAKDOWN"
 *       )
 */
public class RelayScriptModule {

    private final RelayGatewayHook hook;

    public RelayScriptModule(RelayGatewayHook hook) {
        this.hook = hook;
    }

    /**
     * Report an issue to Relay.
     *
     * @param title          Issue title (required)
     * @param category       Issue category: EQUIPMENT_BREAKDOWN, MAINTENANCE, SAFETY,
     *                       GENERAL, SUPPLY_SHORTAGE, INJURY, FACILITY, VEHICLE, EMPLOYEE
     * @param priority       Issue priority: LOW, MEDIUM, HIGH, CRITICAL
     * @param description    Optional description
     * @param stationId      Workstation or machine identifier
     * @param locationId     Relay location ID
     * @param departmentId   Relay department ID
     * @param idempotencyKey Unique key for deduplication (auto-generated if not provided)
     * @return               Relay issue ID string
     */
    public String report(
        String title,
        String category,
        String priority,
        String description,
        String stationId,
        String locationId,
        String departmentId,
        String idempotencyKey
    ) throws Exception {
        RelayReportFunction fn = new RelayReportFunction(hook);
        Object result = fn.report(new Object[]{
            title, category, priority, description,
            stationId, locationId, departmentId, idempotencyKey, null, null
        });
        return result != null ? result.toString() : "";
    }

    /**
     * Convenience overload: report with title and category only.
     */
    public String report(String title, String category) throws Exception {
        return report(title, category, "MEDIUM", "", "", "", "", "");
    }

    /**
     * Check whether the Relay connection is healthy.
     * Returns true if the API is reachable and the device token is valid.
     */
    public boolean isConnected() {
        try {
            String token  = hook.getDeviceToken();
            String apiUrl = hook.getApiUrl();
            if (token == null || token.isEmpty()) return false;

            java.net.URL url = new java.net.URL(apiUrl + "/api/health");
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(5_000);
            conn.setReadTimeout(5_000);
            conn.setRequestMethod("GET");
            int code = conn.getResponseCode();
            return code == 200;
        } catch (Exception e) {
            return false;
        }
    }
}
