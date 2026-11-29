package app.textstack.mobile;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Before the bridge starts: it takes the list of plugins then.
        registerPlugin(ShellPlugin.class);
        super.onCreate(savedInstanceState);
        // No bridge: the device has no WebView and Capacitor shows its own screen for that.
        if (bridge != null) bridge.setWebViewClient(new ReaderFrameClient(bridge));
    }
}
