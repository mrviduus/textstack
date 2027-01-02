package app.textstack.mobile;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** The start icon leaves after this time, also if the page did not say that its loading scene is drawn. */
    private static final long ICON_MAX_MS = 2000;
    /** Android sometimes starts the activity with no start icon (a new font size, for example), so nothing says that it left. */
    private static final long ICON_LEAVES_MS = 300;
    private boolean sceneDrawn;
    private boolean iconLeft;
    private Runnable whenIconLeft;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The start icon stays until the loading scene is under it, in the same place, and then leaves with no fade.
        long start = SystemClock.uptimeMillis();
        SplashScreen icon = SplashScreen.installSplashScreen(this);
        icon.setKeepOnScreenCondition(() -> !sceneDrawn && SystemClock.uptimeMillis() - start < ICON_MAX_MS);
        // Android 12 has its own call. There the library's call also sets the bars' icons to white, on a light page too.
        if (Build.VERSION.SDK_INT >= 31) getSplashScreen().setOnExitAnimationListener((view) -> { view.remove(); iconLeft(); });
        else icon.setOnExitAnimationListener((view) -> { view.remove(); iconLeft(); });
        // Before the bridge starts: it takes the list of plugins then.
        registerPlugin(ShellPlugin.class);
        // Android starts the app again from Recents with the intent of the first start. A password reset link
        // must open its page one time only (apps/web platform/android/appLinks.ts), so that start has no link.
        boolean again = savedInstanceState != null
            || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (again) getIntent().setData(null);
        super.onCreate(savedInstanceState);
        ShellPlugin.edgeToEdge = edgeToEdge(getWindow());
        // No bridge: the device has no WebView and Capacitor shows its own screen for that.
        if (bridge != null) bridge.setWebViewClient(new ReaderFrameClient(bridge));
        else sceneDrawn = true;
    }

    /** The page's loading scene is drawn under the start icon: the icon leaves, then `then` runs (`ShellPlugin.sceneShown`). */
    void sceneDrawn(Runnable then) {
        sceneDrawn = true;
        whenIconLeft = then;
        if (iconLeft) iconLeft();
        else getWindow().getDecorView().postDelayed(this::iconLeft, ICON_LEAVES_MS);
    }

    private void iconLeft() {
        iconLeft = true;
        Runnable then = whenIconLeft;
        whenIconLeft = null;
        if (then != null) then.run();
    }

    /**
     * The window draws under the status and navigation bars, as Android 15 and later do by themselves. Then the
     * reader can take the whole screen (`ShellPlugin.setUnderBars`); elsewhere `ShellPlugin` pads the WebView by
     * the bars, and the window's background shows behind them. Clear bars: the background gives their colour.
     * Not before Android 8.1 (27): there the navigation bar's buttons are always white, and a clear bar on a light
     * page hides them. That Android keeps the page inside the bars.
     */
    static boolean edgeToEdge(Window window) {
        if (Build.VERSION.SDK_INT >= 35) return true;
        if (Build.VERSION.SDK_INT < 27) return false;
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            window.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        return true;
    }
}
