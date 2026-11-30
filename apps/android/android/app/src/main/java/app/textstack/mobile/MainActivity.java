package app.textstack.mobile;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Before the bridge starts: it takes the list of plugins then.
        registerPlugin(ShellPlugin.class);
        // Android starts the app again from Recents with the intent of the first start. A password reset link
        // must open its page one time only (apps/web platform/android/appLinks.ts), so that start has no link.
        boolean again = savedInstanceState != null
            || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (again) getIntent().setData(null);
        super.onCreate(savedInstanceState);
        // No bridge: the device has no WebView and Capacitor shows its own screen for that.
        if (bridge != null) bridge.setWebViewClient(new ReaderFrameClient(bridge));
    }
}
