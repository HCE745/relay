package software.getrelay.ignition;

import com.inductiveautomation.ignition.gateway.localdb.persistence.PersistentRecord;
import com.inductiveautomation.ignition.gateway.localdb.persistence.RecordMeta;
import com.inductiveautomation.ignition.gateway.localdb.persistence.StringField;
import simpleorm.dataset.SFieldFlags;

/**
 * Persistent settings for the Relay Ignition Module.
 *
 * Stored in the Ignition Gateway's local database (IDB) so they survive
 * Gateway restarts. Configure via Gateway → Config → Relay (after module install).
 *
 * Note on unsigned module installation:
 *   This module is NOT signed by Inductive Automation. To install it on a
 *   production Ignition Gateway, navigate to:
 *     Gateway → Config → Gateway Settings → Allow Unsigned Modules → Enabled
 *   Restart the gateway after changing this setting. IA-signed modules do not
 *   require this step, but signing requires a partnership agreement with
 *   Inductive Automation. See README.md for details.
 */
public class RelayModuleSettings extends PersistentRecord {

    // ── ORM metadata ─────────────────────────────────────────────────────────

    public static final RecordMeta<RelayModuleSettings> META =
        new RecordMeta<>(RelayModuleSettings.class, "RelayModuleSettings");

    // ── Fields ────────────────────────────────────────────────────────────────

    public static final StringField DeviceToken = new StringField(META, "DeviceToken",
        SFieldFlags.SMANDATORY)
        .setDefault("");

    public static final StringField ApiUrl = new StringField(META, "ApiUrl",
        SFieldFlags.SMANDATORY)
        .setDefault("https://app.getrelay.software");

    // ── Accessors ─────────────────────────────────────────────────────────────

    @Override
    public RecordMeta<?> getMeta() {
        return META;
    }

    public String getDeviceToken() {
        return getString(DeviceToken);
    }

    public void setDeviceToken(String token) {
        setString(DeviceToken, token);
    }

    public String getApiUrl() {
        return getString(ApiUrl);
    }

    public void setApiUrl(String url) {
        setString(ApiUrl, url);
    }
}
