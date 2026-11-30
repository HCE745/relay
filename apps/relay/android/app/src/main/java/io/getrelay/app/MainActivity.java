package io.getrelay.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import io.getrelay.app.scanner.ZebraDataWedgePlugin;
import io.getrelay.app.scanner.HoneywellScannerPlugin;
import io.getrelay.app.scanner.GenericIntentScannerPlugin;
import io.getrelay.app.scanner.NfcScannerPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Register scanner plugins before the Bridge is built in super.onCreate()
        registerPlugin(ZebraDataWedgePlugin.class);
        registerPlugin(HoneywellScannerPlugin.class);
        registerPlugin(GenericIntentScannerPlugin.class);
        registerPlugin(NfcScannerPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Deliver NFC foreground dispatch intents to the bridge
        setIntent(intent);
    }
}
