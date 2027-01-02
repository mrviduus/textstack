package app.textstack.mobile;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;

/**
 * What the web app asks of the shell that no Capacitor plugin does. The WebView sits inside the status and
 * navigation bars, and the window's background shows behind them: `setBarsBackground` paints it in the
 * page's colour, so the bars follow the app's theme and the reader's (apps/web platform/android/systemBars.ts).
 * The reader asks for the whole screen (`setUnderBars`): its page shading must reach the screen's edges.
 */
@CapacitorPlugin(name = "Shell")
public class ShellPlugin extends Plugin {
    private static final int BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
    private boolean underBars;
    /** The window draws under the bars (MainActivity.edgeToEdge): the reader may take the whole screen. */
    static boolean edgeToEdge;

    /**
     * The WebView's place in the window. Capacitor's own handling is off (capacitor.config.json,
     * `SystemBars.insetsHandling`): it has no way to let one page under the bars. The keyboard always takes
     * its room.
     */
    @Override
    public void load() {
        View decor = getActivity().getWindow().getDecorView();
        // Not the padding of the window: that one also moves the start icon (MainActivity) when it leaves.
        View page = decor.findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, insets) -> {
            Insets bars = insets.getInsets(BARS);
            boolean keyboard = insets.isVisible(WindowInsetsCompat.Type.ime());
            int ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            if (underBars) page.setPadding(0, 0, 0, keyboard ? ime : 0);
            else page.setPadding(bars.left, bars.top, bars.right, keyboard ? ime : bars.bottom);
            return new WindowInsetsCompat.Builder(insets).setInsets(BARS, Insets.NONE).build();
        });
    }

    /**
     * `under`: the WebView takes the whole screen, under the status and navigation bars. Resolves with
     * `under` as it is now and the bars' sizes in CSS pixels (a hidden bar keeps its size, so the text does
     * not move when it hides). `icon`: this APK keeps the start icon until `sceneShown`. An older APK does not say it, and
     * there the page must not call `sceneShown`: Capacitor gives no answer to a method that it does not know.
     */
    @PluginMethod
    public void setUnderBars(PluginCall call) {
        boolean under = Boolean.TRUE.equals(call.getBoolean("under")) && edgeToEdge;
        getActivity().runOnUiThread(() -> {
            View decor = getActivity().getWindow().getDecorView();
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
            Insets bars = insets == null ? Insets.NONE : insets.getInsetsIgnoringVisibility(BARS);
            float density = getContext().getResources().getDisplayMetrics().density;
            underBars = under;
            decor.requestApplyInsets();
            call.resolve(new JSObject().put("under", under).put("icon", true)
                .put("top", Math.round(bars.top / density)).put("right", Math.round(bars.right / density))
                .put("bottom", Math.round(bars.bottom / density)).put("left", Math.round(bars.left / density)));
        });
    }

    /** The loading scene is in the page (apps/web loading/boot.ts): when it is drawn, the start icon leaves. Resolves then. */
    @PluginMethod
    public void sceneShown(PluginCall call) {
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            // The WebView is gone with its activity.
            if (activity.isDestroyed()) return;
            getBridge().getWebView().postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long id) {
                    activity.sceneDrawn(call::resolve);
                }
            });
        });
    }

    /**
     * `on`: false while the reader is on the screen. Then a selection of book text gets no system text menu
     * (`ShellWebView`, #1854).
     */
    @PluginMethod
    public void setSystemTextMenu(PluginCall call) {
        ShellWebView.readerOpen = !Boolean.TRUE.equals(call.getBoolean("on"));
        call.resolve();
    }

    /**
     * The handle of the reader's side menu is at the right edge, where Android takes a swipe for Back. In this area
     * (CSS pixels, from the right edge) the swipe goes to the page. `height` 0: no area. Before Android 10 there is no such Back.
     */
    @PluginMethod
    public void setEdgeHandle(PluginCall call) {
        double top = call.getDouble("top", 0.0), width = call.getDouble("width", 0.0), height = call.getDouble("height", 0.0);
        getActivity().runOnUiThread(() -> {
            WebView page = getBridge().getWebView();
            float density = getContext().getResources().getDisplayMetrics().density;
            Rect area = new Rect(page.getWidth() - (int) Math.ceil(width * density), (int) Math.floor(top * density),
                page.getWidth(), (int) Math.ceil((top + height) * density));
            ViewCompat.setSystemGestureExclusionRects(page, height > 0 ? Collections.singletonList(area) : Collections.emptyList());
            call.resolve();
        });
    }

    /** The system's list of apps for `text`. `title` is the subject, for an app that has one (e-mail). */
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) {
            call.reject("text is needed");
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        String title = call.getString("title");
        if (title != null) send.putExtra(Intent.EXTRA_SUBJECT, title);
        getActivity().startActivity(Intent.createChooser(send, null));
        call.resolve();
    }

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

    /**
     * The live updates (#1762): `level` is the native level of this APK (`plugins.Shell.nativeLevel` in
     * capacitor.config.ts); the app takes only a bundle of this level. `signed`: the config has the public key
     * that checks a bundle's signature. With no key, the app takes no bundle.
     */
    @PluginMethod
    public void nativeLevel(PluginCall call) {
        String key = getBridge().getConfig().getPluginConfiguration("LiveUpdate").getString("publicKey", null);
        call.resolve(new JSObject().put("level", getConfig().getInt("nativeLevel", 0)).put("signed", key != null && !key.isEmpty()));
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
            call.resolve(new JSObject().put("values", InstallMove.storedKeys(getContext(), keys.<String>toList())));
        } catch (Exception e) {
            call.reject("the Expo app's settings were not read: " + e.getMessage(), e);
        }
    }
}
