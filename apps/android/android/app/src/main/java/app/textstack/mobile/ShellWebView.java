package app.textstack.mobile;

import android.content.Context;
import android.graphics.Rect;
import android.util.AttributeSet;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;

import com.getcapacitor.CapacitorWebView;

/**
 * Capacitor's WebView, with one change: in the reader, a selection of book text gets no system text menu
 * (Copy, Select all, Share, …). The reader shows its own selection bar there, and the system menu covered it
 * (#1854; the Expo app had the same fix, #1411). A text field keeps the menu: it has Paste.
 * `res/layout/capacitor_bridge_layout_main.xml` puts this view in place of Capacitor's.
 */
public class ShellWebView extends CapacitorWebView {
    /** The reader is on the screen (`ShellPlugin.setSystemTextMenu`). */
    static volatile boolean readerOpen;

    public ShellWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        return super.startActionMode(new NoBookTextMenu(callback), type);
    }

    /** The WebView's own callback, except that the menu of a book text selection in the reader stays empty. */
    private static class NoBookTextMenu extends ActionMode.Callback2 {
        private final ActionMode.Callback inner;

        NoBookTextMenu(ActionMode.Callback inner) {
            this.inner = inner;
        }

        @Override
        public boolean onCreateActionMode(ActionMode mode, Menu menu) {
            boolean ok = inner.onCreateActionMode(mode, menu);
            emptyForBookText(menu);
            return ok;
        }

        @Override
        public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
            boolean changed = inner.onPrepareActionMode(mode, menu);
            emptyForBookText(menu);
            return changed;
        }

        // The WebView fills the menu again at each change of the selection (onPrepareActionMode): empty it each time.
        private static void emptyForBookText(Menu menu) {
            boolean textField = menu.findItem(android.R.id.paste) != null || menu.findItem(android.R.id.cut) != null;
            if (readerOpen && !textField) menu.clear();
        }

        @Override
        public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
            return inner.onActionItemClicked(mode, item);
        }

        @Override
        public void onDestroyActionMode(ActionMode mode) {
            inner.onDestroyActionMode(mode);
        }

        // The floating menu asks where the selection is.
        @Override
        public void onGetContentRect(ActionMode mode, View view, Rect outRect) {
            if (inner instanceof ActionMode.Callback2) ((ActionMode.Callback2) inner).onGetContentRect(mode, view, outRect);
            else super.onGetContentRect(mode, view, outRect);
        }
    }
}
