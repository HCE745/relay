package software.getrelay.ignition;

import com.inductiveautomation.ignition.common.licensing.LicenseState;
import com.inductiveautomation.ignition.common.script.ScriptManager;
import com.inductiveautomation.ignition.common.script.hints.PropertiesFileDocProvider;
import com.inductiveautomation.ignition.gateway.model.AbstractGatewayModuleHook;
import com.inductiveautomation.ignition.gateway.model.GatewayContext;

/**
 * Gateway hook for the Relay Ignition Module.
 * Registers the system.relay scripting namespace on startup.
 */
public class RelayGatewayHook extends AbstractGatewayModuleHook {

    private GatewayContext context;
    private RelayModuleSettings settings;

    @Override
    public void setup(GatewayContext context) {
        this.context = context;
        // Load persisted settings (device token, API URL)
        this.settings = context.getLocalPersistenceInterface()
            .find(RelayModuleSettings.META, 0L);
        if (this.settings == null) {
            this.settings = context.getLocalPersistenceInterface()
                .createNew(RelayModuleSettings.META);
            context.getLocalPersistenceInterface().save(settings);
        }
    }

    @Override
    public void startup(LicenseState activationState) {
        // Module started
    }

    @Override
    public void shutdown() {
        // Module stopped
    }

    @Override
    public void initializeScriptManager(ScriptManager manager) {
        // Register system.relay scripting namespace
        manager.addScriptModule(
            "system.relay",
            new RelayScriptModule(this),
            new PropertiesFileDocProvider()
        );
    }

    public String getDeviceToken() {
        return settings != null ? settings.getDeviceToken() : "";
    }

    public String getApiUrl() {
        String url = settings != null ? settings.getApiUrl() : "";
        return (url == null || url.isEmpty()) ? "https://app.getrelay.software" : url;
    }
}
