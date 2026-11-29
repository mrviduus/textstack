package app.textstack.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.text.TextUtils;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * The install move (#1643): the first launch after the update from the Expo app takes that app's data.
 * The Expo app's files are read and copied, never changed and never deleted. The books (`files/v2/`) need
 * no move: both apps keep them in the same folder.
 */
final class InstallMove {
    /** A database is its file and the files SQLite keeps beside it (a journal after a crash, a write-ahead log). */
    private static final String[] PARTS = {"-journal", "-wal", "-shm", ""};

    /** Read and write (a journal must apply), and no `android_metadata` table added to the copy. */
    private static final int OPEN = SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.NO_LOCALIZED_COLLATORS;

    /** The stored state while the copy is made: a launch that finds it looks at what the last one left. */
    private static final String MOVING = "moving";

    private InstallMove() {}

    /**
     * Copies expo-sqlite's `files/SQLite/textstack-v2` to the SQLite plugin's `databases/textstack-v2SQLite.db`,
     * once per install: the answer is stored, so a later launch never copies the Expo app's old rows again
     * (not even when the plugin's database is gone). No copy when the Expo app left no database, or when the
     * plugin's database is there already. `fromExpo`: this install's database is the Expo app's.
     * The copy is made under another name and compared with the source byte for byte; only then it takes the
     * plugin's name (the database file last). So the plugin's database is there only whole, and a failure
     * leaves no half of it: the next launch starts again.
     */
    static JSObject moveDatabase(Context context) throws Exception {
        SharedPreferences stored = context.getSharedPreferences("install_move", Context.MODE_PRIVATE);
        String state = stored.getString("state", null);
        JSObject out = new JSObject();
        out.put("moved", false);
        if (state == null || MOVING.equals(state)) {
            File from = new File(context.getFilesDir(), "SQLite/textstack-v2");
            File to = context.getDatabasePath("textstack-v2SQLite.db");
            // An earlier launch ended after the copy took its name and before the answer was stored.
            boolean movedBefore = MOVING.equals(state) && to.exists();
            boolean move = !movedBefore && from.isFile() && !to.exists();
            if (move) {
                store(stored, MOVING);
                copyChecked(from, to, out);
            }
            state = move || movedBefore ? "expo" : "none";
            store(stored, state);
            out.put("moved", move);
        }
        out.put("fromExpo", "expo".equals(state));
        return out;
    }

    private static void store(SharedPreferences stored, String state) throws IOException {
        if (!stored.edit().putString("state", state).commit()) throw new IOException("the move's state was not stored");
    }

    /**
     * The checked copy of `from` at `to`. `out` gets the copy's rows by table (`counts`), or why they could
     * not be read (`damaged`). A damaged database is moved as it is: the move keeps what the Expo app had, and
     * a refusal would lock the reader out of a library that app could still open.
     */
    private static void copyChecked(File from, File to, JSObject out) throws Exception {
        File dir = to.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no databases folder");
        File copy = new File(dir, "textstack-v2-moving.db");
        copyDatabase(from, copy);
        try {
            // Opening applies a journal or a log the Expo app left, so the count is of what that app would read.
            // The handler does nothing: Android's own deletes a database it finds damaged.
            SQLiteDatabase db = SQLiteDatabase.openDatabase(copy.getPath(), null, OPEN, damaged -> {});
            try {
                String check = one(db, "PRAGMA quick_check");
                if (!"ok".equals(check)) out.put("damaged", String.valueOf(check));
                JSObject counts = new JSObject();
                try (Cursor tables = db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", null)) {
                    while (tables.moveToNext()) {
                        String table = tables.getString(0);
                        counts.put(table, Long.parseLong(one(db, "SELECT count(*) FROM \"" + table.replace("\"", "\"\"") + "\"")));
                    }
                }
                out.put("counts", counts);
            } finally {
                db.close();
            }
        } catch (SQLiteException e) {
            out.put("damaged", String.valueOf(e.getMessage()));
        }
        for (String part : PARTS) {
            File piece = new File(copy.getPath() + part), named = new File(to.getPath() + part);
            // No such part now: one that an earlier, failed move left under the name must not stay beside the new file.
            boolean done = piece.isFile() ? piece.renameTo(named) : !named.exists() || named.delete();
            if (!done) throw new IOException("the copy did not take its name: " + named.getName());
        }
    }

    /**
     * The asked keys of the Expo app's AsyncStorage (`databases/RKStorage`, table `catalystLocalStorage`),
     * read from a copy in the cache folder. No such database: no keys. One that SQLite cannot read (damaged,
     * or with no such table): no keys, as AsyncStorage itself starts empty then. A copy that fails is an error.
     */
    static JSObject storedKeys(Context context, List<String> keys) throws Exception {
        JSObject out = new JSObject();
        File from = context.getDatabasePath("RKStorage");
        if (!from.isFile() || keys.isEmpty()) return out;
        File copy = new File(context.getCacheDir(), "install-move-RKStorage");
        try {
            copyDatabase(from, copy);
            SQLiteDatabase db = SQLiteDatabase.openDatabase(copy.getPath(), null, OPEN);
            try {
                String marks = TextUtils.join(",", Collections.nCopies(keys.size(), "?"));
                try (Cursor rows = db.rawQuery("SELECT key, value FROM catalystLocalStorage WHERE key IN (" + marks + ")", keys.toArray(new String[0]))) {
                    while (rows.moveToNext()) out.put(rows.getString(0), rows.getString(1));
                }
            } finally {
                db.close();
            }
        } catch (SQLiteException unreadable) {
            return new JSObject();
        } finally {
            for (String part : PARTS) new File(copy.getPath() + part).delete();
        }
        return out;
    }

    private static String one(SQLiteDatabase db, String sql) {
        try (Cursor c = db.rawQuery(sql, null)) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }

    /** Every part of the database at `from` that exists, to the same part of `to`; an old part of `to` goes first. */
    private static void copyDatabase(File from, File to) throws Exception {
        for (String part : PARTS) {
            File source = new File(from.getPath() + part), target = new File(to.getPath() + part);
            if (target.exists() && !target.delete()) throw new IOException("an old copy is in the way: " + target.getName());
            if (!source.isFile()) continue;
            byte[] written = copy(source, target);
            if (!Arrays.equals(written, sha256(source)) || !Arrays.equals(written, sha256(target))) {
                throw new IOException("the copy differs from the source: " + source.getName());
            }
        }
    }

    /** Copies and returns the SHA-256 of the bytes it read. */
    private static byte[] copy(File source, File target) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (InputStream in = new FileInputStream(source); FileOutputStream out = new FileOutputStream(target)) {
            for (int n; (n = in.read(buffer)) > 0; ) {
                digest.update(buffer, 0, n);
                out.write(buffer, 0, n);
            }
            out.getFD().sync();
        }
        return digest.digest();
    }

    private static byte[] sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (InputStream in = new FileInputStream(file)) {
            for (int n; (n = in.read(buffer)) > 0; ) digest.update(buffer, 0, n);
        }
        return digest.digest();
    }
}
