package app.textstack.mobile;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;

import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * What the web app asks of the shell that no Capacitor plugin does. The WebView sits inside the status and
 * navigation bars, and the window's background shows behind them: `setBarsBackground` paints it in the
 * page's colour, so the bars follow the app's theme and the reader's (apps/web platform/android/systemBars.ts).
 */
@CapacitorPlugin(name = "Shell")
public class ShellPlugin extends Plugin {
    @PluginMethod
    public void setBarsBackground(PluginCall call) {
        Integer r = call.getInt("r"), g = call.getInt("g"), b = call.getInt("b");
        if (r == null || g == null || b == null) {
            call.reject("r, g and b are needed");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().setBackgroundDrawable(new ColorDrawable(Color.rgb(r, g, b)));
            call.resolve();
        });
    }

    /** The install move (#1643, `InstallMove`): the Expo app's database becomes this app's. */
    @PluginMethod
    public void moveExpoDatabase(PluginCall call) {
        try {
            call.resolve(InstallMove.moveDatabase(getContext()));
        } catch (Exception e) {
            call.reject("the install move failed: " + e.getMessage(), e);
        }
    }

    /** The install move: the values of `keys` in the Expo app's AsyncStorage, as `{ values: { key: value } }`. */
    @PluginMethod
    public void expoStoredKeys(PluginCall call) {
        try {
            JSArray keys = call.getArray("keys", new JSArray());
            call.resolve(new com.getcapacitor.JSObject().put("values", InstallMove.storedKeys(getContext(), keys.<String>toList())));
        } catch (Exception e) {
            call.reject("the Expo app's settings were not read: " + e.getMessage(), e);
        }
    }
}
