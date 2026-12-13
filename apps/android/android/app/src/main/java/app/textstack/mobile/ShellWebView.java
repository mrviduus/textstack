package app.textstack.mobile;

import android.content.Context;
import android.os.Build;
import android.graphics.Rect;
import android.util.AttributeSet;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.textclassifier.TextClassifier;

import com.getcapacitor.CapacitorWebView;

/**
 * Capacitor's WebView, with one change: while the reader is on the screen, a text selection gets no system text
 * menu (Copy, Select all, Share, …). The reader shows its own selection bar for book text, and the system menu
 * covered it (#1854; the Expo app had the same fix, #1411). This holds for all text of the reading screen, also
 * a popup's text: the WebView does not know which frame a selection is in. A text field keeps the menu.
 * `res/layout/capacitor_bridge_layout_main.xml` puts this view in place of Capacitor's.
 */
public class ShellWebView extends CapacitorWebView {
    /** The reader is on the screen (`ShellPlugin.setSystemTextMenu`). A new page load sets it back (ReaderFrameClient). */
    static volatile boolean readerOpen;

    public ShellWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        // No text classifier: it put its own action ("Define", with the Google icon) over a selection,
        // and an empty menu does not remove it. The reader has its own word card. This also turns off
        // smart selection, in text fields too.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) setTextClassifier(TextClassifier.NO_OP);
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        return super.startActionMode(new NoBookTextMenu(callback), type);
    }

    /** The WebView's own callback, except that the menu of a selection on the reading screen stays empty. */
    private class NoBookTextMenu extends ActionMode.Callback2 {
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
        private void emptyForBookText(Menu menu) {
            // An empty field with an empty clipboard has no Paste and no Cut: the last touch says it is a field.
            boolean textField = menu.findItem(android.R.id.paste) != null || menu.findItem(android.R.id.cut) != null
                || getHitTestResult().getType() == HitTestResult.EDIT_TEXT_TYPE;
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
