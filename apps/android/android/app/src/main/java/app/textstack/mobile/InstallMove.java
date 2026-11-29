package app.textstack.mobile;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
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

    private InstallMove() {}

    /**
     * Copies expo-sqlite's `files/SQLite/textstack-v2` to the SQLite plugin's `databases/textstack-v2SQLite.db`.
     * Does nothing when the Expo app left no database, or when the plugin's database is there already.
     * The copy is made under another name, compared with the source byte for byte, opened and checked; only
     * then it takes the plugin's name (the database file last). So the plugin's database is there only whole,
     * and a failure leaves no half of it: the next launch starts again.
     */
    static JSObject moveDatabase(Context context) throws Exception {
        File from = new File(context.getFilesDir(), "SQLite/textstack-v2");
        File to = context.getDatabasePath("textstack-v2SQLite.db");
        JSObject out = new JSObject();
        boolean move = from.isFile() && !to.exists();
        out.put("moved", move);
        if (!move) return out;

        File dir = to.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no databases folder");
        File copy = new File(dir, "textstack-v2-moving.db");
        copyDatabase(from, copy);
        // Opening applies a journal or a log the Expo app left, so the count is of what that app would read.
        JSObject counts = new JSObject();
        SQLiteDatabase db = SQLiteDatabase.openDatabase(copy.getPath(), null, OPEN);
        try {
            String check = one(db, "PRAGMA quick_check");
            if (!"ok".equals(check)) throw new IOException("the copied database is damaged: " + check);
            try (Cursor tables = db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", null)) {
                while (tables.moveToNext()) {
                    String table = tables.getString(0);
                    counts.put(table, Long.parseLong(one(db, "SELECT count(*) FROM \"" + table.replace("\"", "\"\"") + "\"")));
                }
            }
        } finally {
            db.close();
        }
        for (String part : PARTS) {
            File piece = new File(copy.getPath() + part), named = new File(to.getPath() + part);
            // No such part now: one that an earlier, failed move left under the name must not stay beside the new file.
            boolean done = piece.isFile() ? piece.renameTo(named) : !named.exists() || named.delete();
            if (!done) throw new IOException("the copy did not take its name: " + named.getName());
        }
        out.put("counts", counts);
        return out;
    }

    /**
     * The asked keys of the Expo app's AsyncStorage (`databases/RKStorage`, table `catalystLocalStorage`),
     * read from a copy in the cache folder. No such database: no keys.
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
