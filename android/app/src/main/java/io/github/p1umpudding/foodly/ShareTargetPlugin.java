package io.github.p1umpudding.foodly;

import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * „Teilen an Foodly“ (#645): a link or text (text/plain) or one photo (image/*) shared from another app. Capacitor hands
 * every intent to handleOnNewIntent, the launch intent too (BridgeActivity.load), so this covers the cold start and the
 * running app alike. The web side always fetches the share with consume(); the event only says there is one, so a
 * share that arrives before the web listens still waits here (src/native/shareTarget.ts).
 */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {

    // A shared photo is copied into the app's cache (the content:// grant only lasts as long as the activity); above
    // this size it is refused rather than loaded into the WebView.
    private static final long MAX_IMAGE_BYTES = 20L * 1024 * 1024;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private JSObject pending = null;
    private long photoCounter = 0;

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        // Reopened from recents: Android hands over the original share again.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        // Done with: an activity rebuilt while the app runs must not see the same share again.
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        String type = intent.getType();
        if (type != null && type.startsWith("image/")) {
            Uri uri = streamOf(intent);
            if (uri == null) return;
            // Off the main thread: a photo of several MB would stall the UI.
            io.execute(() -> deliver(copyImage(uri)));
        } else {
            JSObject share = new JSObject();
            share.put("kind", "text");
            share.put("text", intent.getStringExtra(Intent.EXTRA_TEXT));
            share.put("subject", intent.getStringExtra(Intent.EXTRA_SUBJECT));
            deliver(share);
        }
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSObject share;
        synchronized (this) {
            share = pending;
            pending = null;
        }
        call.resolve(share != null ? share : new JSObject());
    }

    private void deliver(JSObject share) {
        synchronized (this) {
            pending = share;
        }
        notifyListeners("shareReceived", new JSObject());
    }

    @SuppressWarnings("deprecation")
    private static Uri streamOf(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        return intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private JSObject copyImage(Uri uri) {
        JSObject share = new JSObject();
        File dir = new File(getContext().getCacheDir(), "shared");
        // A file per share: a newer photo must not overwrite one the web side may still be reading. Older ones go.
        File target = new File(dir, "shared-photo-" + System.currentTimeMillis() + "-" + (++photoCounter));
        ContentResolver resolver = getContext().getContentResolver();
        try {
            if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("no cache dir");
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - 60_000) f.delete();
            long total = 0;
            try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(target)) {
                if (in == null) throw new Exception("no stream");
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_IMAGE_BYTES) throw new Exception("too large");
                    out.write(buffer, 0, read);
                }
            }
            share.put("kind", "image");
            share.put("path", target.getAbsolutePath());
            share.put("mimeType", resolver.getType(uri));
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            share.put("kind", "error");
            share.put("reason", "too large".equals(e.getMessage()) ? "too-large" : "unreadable");
        }
        return share;
    }
}
