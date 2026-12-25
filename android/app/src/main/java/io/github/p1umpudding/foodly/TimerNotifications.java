package io.github.p1umpudding.foodly;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Draws the timer notifications and sets their alarms (#656). Everything goes through a TimerBoard in
 * SharedPreferences, so taps and alarms work without the app running. The system counts the time down in the
 * notification; nothing here ticks and no service is needed (docs/decisions/0012-native-timer-plugin.md).
 */
final class TimerNotifications {

    static final String ACTION_ALARM = "io.github.p1umpudding.foodly.TIMER_ALARM";
    static final String ACTION_DISMISSED = "io.github.p1umpudding.foodly.TIMER_DISMISSED";
    /** The activity's intent action for a tap on a notification: open the timer panel. */
    static final String ACTION_OPEN = "io.github.p1umpudding.foodly.OPEN_TIMERS";

    private static final String PREFS = "FoodlyTimers";
    private static final String KEY = "board";
    // „Timer“ existed before (#328) with these settings; Android keeps what the user changed in it.
    private static final String CHANNEL_ALARM = "timers";
    private static final String CHANNEL_RUNNING = "timers-running";
    private static final String GROUP = "timers-running";
    // Tags tell the notifications apart, the number is always the same.
    private static final int NOTIFICATION = 1;
    private static final String TAG_SUMMARY = "timers";
    private static final String TAG_RUNNING = "timer:";
    private static final String TAG_FINISHED = "finished:";

    private TimerNotifications() {}

    // --- What happens. All synchronized: the plugin calls from its own thread, the receiver from the main thread.

    static synchronized void sync(
        Context context,
        String owner,
        List<TimerBoard.Entry> timers,
        Set<String> rang,
        long ack
    ) {
        TimerBoard board = load(context);
        if (board.belongsToAnother(owner)) {
            clear(context);
            board = load(context);
        }
        board.owner = owner;
        Collection<TimerBoard.Entry> before = new ArrayList<>(board.timers.values());
        for (TimerBoard.Entry t : board.sync(timers, rang, ack, System.currentTimeMillis())) showFinished(context, t);
        save(context, board);
        draw(context, before, board);
    }

    /** Returns whether the tap changed anything, i.e. whether the app has something to take over. */
    static synchronized boolean tap(Context context, String id, String kind) {
        TimerBoard board = load(context);
        Collection<TimerBoard.Entry> before = new ArrayList<>(board.timers.values());
        boolean changed = board.tap(id, kind, System.currentTimeMillis());
        if (changed) save(context, board);
        draw(context, before, board);
        return changed;
    }

    static synchronized void alarm(Context context, String id, boolean appRings) {
        // The app takes the timer off the board with its next sync; if it didn't ring after all, that brings the message.
        if (appRings) return;
        TimerBoard board = load(context);
        Collection<TimerBoard.Entry> before = new ArrayList<>(board.timers.values());
        TimerBoard.Entry ended = board.finish(id, System.currentTimeMillis());
        if (ended != null) {
            showFinished(context, ended);
            save(context, board);
        }
        // Not due (the clock was set back): draw sets the alarm again.
        draw(context, before, board);
    }

    /** After a restart of the phone, an app update or a swipe: everything back in its place. */
    static synchronized void restore(Context context) {
        TimerBoard board = load(context);
        draw(context, new ArrayList<>(), board);
    }

    static synchronized void clear(Context context) {
        TimerBoard board = load(context);
        Collection<TimerBoard.Entry> before = new ArrayList<>(board.timers.values());
        board.clear();
        save(context, board);
        draw(context, before, board);
        // „… ist fertig“ names a timer, too.
        manager(context).cancelAll();
    }

    static synchronized TimerBoard board(Context context) {
        return load(context);
    }

    // --- Drawing

    private static void draw(Context context, Collection<TimerBoard.Entry> before, TimerBoard board) {
        NotificationManager manager = manager(context);
        createChannels(manager);
        // Only what changed: Android drops updates of an app that posts too many at once. What isn't there although it
        // should be (permission just granted) counts as changed.
        Set<String> visible = new HashSet<>();
        for (StatusBarNotification n : manager.getActiveNotifications()) visible.add(n.getTag());
        Map<String, TimerBoard.Entry> shown = new HashMap<>();
        for (TimerBoard.Entry t : before) {
            shown.put(t.id, t);
            if (board.timers.containsKey(t.id)) continue;
            manager.cancel(TAG_RUNNING + t.id, NOTIFICATION);
            setAlarm(context, t.id, null);
        }
        for (TimerBoard.Entry t : board.timers.values()) {
            // Started again after it ended.
            if (visible.contains(TAG_FINISHED + t.id)) manager.cancel(TAG_FINISHED + t.id, NOTIFICATION);
            if (!visible.contains(TAG_RUNNING + t.id) || !t.showsLike(shown.get(t.id))) {
                manager.notify(TAG_RUNNING + t.id, NOTIFICATION, running(context, t));
            }
            setAlarm(context, t.id, t.running ? t.endAt : null);
        }
        // Also for a single timer, where Android shows just that one: cancelling the summary cancels the whole group.
        if (board.timers.isEmpty()) manager.cancel(TAG_SUMMARY, NOTIFICATION);
        else if (!visible.contains(TAG_SUMMARY) || before.size() != board.timers.size()) {
            manager.notify(TAG_SUMMARY, NOTIFICATION, summary(context, board.timers.size()));
        }
    }

    private static Notification running(Context context, TimerBoard.Entry t) {
        NotificationCompat.Builder builder = base(context, CHANNEL_RUNNING)
            .setContentTitle(t.title())
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setGroup(GROUP)
            // From Android 14 on even an ongoing notification can be swiped away; the timer runs on, so it comes back.
            .setDeleteIntent(broadcast(context, ACTION_DISMISSED, t.id));
        if (t.running) {
            builder.setUsesChronometer(true).setChronometerCountDown(true).setWhen(t.endAt).setShowWhen(true);
            builder.addAction(0, "Pause", broadcast(context, TimerBoard.PAUSE, t.id));
        } else {
            builder.setContentText(t.pausedText()).setShowWhen(false);
            builder.addAction(0, "Fortsetzen", broadcast(context, TimerBoard.RESUME, t.id));
        }
        return builder.addAction(0, "Stopp", broadcast(context, TimerBoard.STOP, t.id)).build();
    }

    private static Notification summary(Context context, int count) {
        return base(context, CHANNEL_RUNNING)
            .setContentTitle(count + " Timer")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setGroup(GROUP)
            .setGroupSummary(true)
            .build();
    }

    private static void showFinished(Context context, TimerBoard.Entry t) {
        NotificationManager manager = manager(context);
        createChannels(manager);
        Notification notification = base(context, CHANNEL_ALARM)
            .setContentTitle("Foodly")
            .setContentText(t.finishedText())
            // Up to Android 7 there are no channels, these two decide.
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .build();
        manager.notify(TAG_FINISHED + t.id, NOTIFICATION, notification);
    }

    private static NotificationCompat.Builder base(Context context, String channel) {
        Intent open = new Intent(context, MainActivity.class).setAction(ACTION_OPEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_foodly)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, FLAGS));
    }

    private static void createChannels(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel alarm = new NotificationChannel(CHANNEL_ALARM, "Timer", NotificationManager.IMPORTANCE_HIGH);
        alarm.enableVibration(true);
        manager.createNotificationChannel(alarm);
        NotificationChannel running = new NotificationChannel(
            CHANNEL_RUNNING,
            "Laufende Timer",
            NotificationManager.IMPORTANCE_LOW
        );
        running.setShowBadge(false);
        manager.createNotificationChannel(running);
    }

    // --- Alarms and intents

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    // Exact where the user allows it, else as close as Android gets (E4).
    private static void setAlarm(Context context, String id, Long endAt) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent intent = broadcast(context, ACTION_ALARM, id);
        if (endAt == null) {
            alarms.cancel(intent);
        } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, intent);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, intent);
        }
    }

    // The timer's id is in the data: extras don't tell two pending intents apart.
    private static PendingIntent broadcast(Context context, String action, String id) {
        Intent intent = new Intent(context, TimerReceiver.class).setAction(action).setData(Uri.fromParts("timer", id, null));
        return PendingIntent.getBroadcast(context, 0, intent, FLAGS);
    }

    private static NotificationManager manager(Context context) {
        return (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    // --- Storage

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static TimerBoard load(Context context) {
        TimerBoard board = new TimerBoard();
        String stored = prefs(context).getString(KEY, null);
        if (stored == null) return board;
        try {
            JSONObject json = new JSONObject(stored);
            board.seq = json.getLong("seq");
            board.owner = json.isNull("owner") ? null : json.getString("owner");
            JSONArray timers = json.getJSONArray("timers");
            for (int i = 0; i < timers.length(); i++) {
                TimerBoard.Entry t = entry(timers.getJSONObject(i));
                board.timers.put(t.id, t);
            }
            JSONArray actions = json.getJSONArray("actions");
            for (int i = 0; i < actions.length(); i++) {
                JSONObject a = actions.getJSONObject(i);
                board.actions.add(
                    new TimerBoard.Action(
                        a.getLong("seq"),
                        a.getString("id"),
                        a.getString("kind"),
                        a.getLong("endAt"),
                        a.getLong("remainingMs")
                    )
                );
            }
        } catch (JSONException e) {
            // Only this class writes it. Whatever was readable stays; the app sends its timers again anyway.
        }
        return board;
    }

    /** A timer as the app sends it and as it is stored. */
    static TimerBoard.Entry entry(JSONObject json) throws JSONException {
        return new TimerBoard.Entry(
            json.getString("id"),
            json.getString("label"),
            json.getBoolean("running"),
            json.getLong("endAt"),
            json.getLong("remainingMs"),
            json.getLong("durationMs")
        );
    }

    static JSONObject json(TimerBoard.Entry t) throws JSONException {
        return new JSONObject()
            .put("id", t.id)
            .put("label", t.label)
            .put("running", t.running)
            .put("endAt", t.endAt)
            .put("remainingMs", t.remainingMs)
            .put("durationMs", t.durationMs);
    }

    static JSONObject json(TimerBoard.Action a) throws JSONException {
        return new JSONObject()
            .put("seq", a.seq)
            .put("id", a.id)
            .put("kind", a.kind)
            .put("endAt", a.endAt)
            .put("remainingMs", a.remainingMs);
    }

    private static void save(Context context, TimerBoard board) {
        try {
            JSONArray timers = new JSONArray();
            for (TimerBoard.Entry t : board.timers.values()) timers.put(json(t));
            JSONArray actions = new JSONArray();
            for (TimerBoard.Action a : board.actions) actions.put(json(a));
            JSONObject json = new JSONObject()
                .put("seq", board.seq)
                .put("owner", board.owner)
                .put("timers", timers).put("actions", actions);
            // commit, not apply: the process may be gone right after a receiver returns.
            prefs(context).edit().putString(KEY, json.toString()).commit();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
