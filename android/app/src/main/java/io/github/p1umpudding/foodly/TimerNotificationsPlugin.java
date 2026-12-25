package io.github.p1umpudding.foodly;

import android.content.Intent;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * The web side's way to the timer notifications (#656), see src/native/androidTimers.ts. Like with ShareTarget the event
 * for a tapped button only says that there is something; the web side fetches it with getBoard, also at its start, and
 * acknowledges it with its next sync.
 */
@CapacitorPlugin(name = "TimerNotifications")
public class TimerNotificationsPlugin extends Plugin {

    // The receiver runs in the same process, if the app runs at all.
    private static volatile TimerNotificationsPlugin instance = null;

    // The web side has its timers: false while the app starts and on pages without them (signed out, „Datenschutz“).
    private volatile boolean webReady = false;

    /** In the foreground only the app's own alarm rings, once its web side is there to do it. */
    static boolean appRings() {
        TimerNotificationsPlugin plugin = instance;
        return plugin != null && plugin.webReady && plugin.getBridge().getApp().isActive();
    }

    static void tapped() {
        TimerNotificationsPlugin plugin = instance;
        if (plugin != null) plugin.notifyListeners("timerAction", new JSObject());
    }

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || !TimerNotifications.ACTION_OPEN.equals(intent.getAction())) return;
        // Reopened from recents: Android hands over the original tap again.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        // Done with: an activity rebuilt while the app runs must not see the same tap again.
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        // Kept until someone listens: on a cold start, or when signed out until the next sign-in.
        notifyListeners("timerOpen", new JSObject(), true);
    }

    /** { owner: string, timers: [{ id, label, running, endAt, remainingMs, durationMs }], rang: [id], ack: number } */
    @PluginMethod
    public void sync(PluginCall call) {
        try {
            JSArray timers = call.getArray("timers", new JSArray());
            List<TimerBoard.Entry> entries = new ArrayList<>();
            for (int i = 0; i < timers.length(); i++) entries.add(TimerNotifications.entry(timers.getJSONObject(i)));
            JSArray ids = call.getArray("rang", new JSArray());
            Set<String> rang = new HashSet<>();
            for (int i = 0; i < ids.length(); i++) rang.add(ids.getString(i));
            long ack = call.getData().optLong("ack", 0);
            TimerNotifications.sync(getContext(), call.getString("owner"), entries, rang, ack);
            webReady = true;
            call.resolve();
        } catch (JSONException e) {
            call.reject("invalid timers", e);
        }
    }

    @PluginMethod
    public void getBoard(PluginCall call) {
        try {
            TimerBoard board = TimerNotifications.board(getContext());
            JSONArray timers = new JSONArray();
            for (TimerBoard.Entry t : board.timers.values()) timers.put(TimerNotifications.json(t));
            JSONArray actions = new JSONArray();
            for (TimerBoard.Action a : board.actions) actions.put(TimerNotifications.json(a));
            JSObject result = new JSObject();
            result.put("owner", board.owner);
            result.put("seq", board.seq);
            result.put("timers", timers);
            result.put("actions", actions);
            call.resolve(result);
        } catch (JSONException e) {
            call.reject("unreadable board", e);
        }
    }

    /** The web side has no timers for now, but the user is still signed in: everything stays, and the plugin rings. */
    @PluginMethod
    public void detach(PluginCall call) {
        webReady = false;
        // Sets the alarms again: one that came just now was left to the app, which may not have got to it.
        TimerNotifications.restore(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        webReady = false;
        TimerNotifications.clear(getContext());
        call.resolve();
    }
}
