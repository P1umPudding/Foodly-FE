package io.github.p1umpudding.foodly;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The timers the notifications show (#656) and what was tapped on them that the app hasn't taken over yet. Plain Java
 * without Android classes, so JVM unit tests cover it. TimerNotifications stores and draws it.
 *
 * <p>The app is the source of its timers and sends them with every change (sync). A tap on a notification changes the
 * timer here at once, with or without a running app, and is kept as an action until the app has acknowledged it. Until
 * then the app's older idea of that timer is ignored.
 */
final class TimerBoard {

    static final String PAUSE = "pause";
    static final String RESUME = "resume";
    static final String STOP = "stop";

    /** endAt counts while running, remainingMs while paused; durationMs is only kept for the app. */
    static final class Entry {

        final String id;
        final String label;
        final boolean running;
        final long endAt;
        final long remainingMs;
        final long durationMs;

        Entry(String id, String label, boolean running, long endAt, long remainingMs, long durationMs) {
            this.id = id;
            this.label = label == null ? "" : label.trim();
            this.running = running;
            this.endAt = endAt;
            this.remainingMs = remainingMs;
            this.durationMs = durationMs;
        }

        /** Whether the notification would look the same and ring at the same time. */
        boolean showsLike(Entry o) {
            return (
                o != null &&
                label.equals(o.label) &&
                running == o.running &&
                endAt == o.endAt &&
                remainingMs == o.remainingMs
            );
        }

        String title() {
            return label.isEmpty() ? "Timer" : label;
        }

        String finishedText() {
            return title() + " ist fertig";
        }

        String pausedText() {
            return "pausiert · " + formatRemaining(remainingMs);
        }
    }

    /** What a tap did. It carries the timer's new state, so the app needn't work it out again. */
    static final class Action {

        final long seq;
        final String id;
        final String kind;
        final long endAt;
        final long remainingMs;

        Action(long seq, String id, String kind, long endAt, long remainingMs) {
            this.seq = seq;
            this.id = id;
            this.kind = kind;
            this.endAt = endAt;
            this.remainingMs = remainingMs;
        }
    }

    final Map<String, Entry> timers = new LinkedHashMap<>();
    final List<Action> actions = new ArrayList<>();
    /** Number of the last action. Never starts again, or the app would take a new action for one it knows. */
    long seq = 0;
    /**
     * The user whose timers these are, null before the first sync and after a sign-out. With it the app can trust the
     * board at its start: the WebView writes its own copy late and may have lost the last seconds before it was killed.
     */
    String owner = null;

    /** A tap on a notification. False when it no longer fits, e.g. a second tap or a timer that has just ended. */
    boolean tap(String id, String kind, long now) {
        Entry t = timers.get(id);
        if (t == null) return false;
        Entry next = null;
        if (PAUSE.equals(kind)) {
            if (!t.running || t.endAt <= now) return false;
            next = new Entry(id, t.label, false, 0, t.endAt - now, t.durationMs);
        } else if (RESUME.equals(kind)) {
            if (t.running) return false;
            next = new Entry(id, t.label, true, now + t.remainingMs, 0, t.durationMs);
        } else if (!STOP.equals(kind)) {
            return false;
        }
        if (next == null) timers.remove(id);
        else timers.put(id, next);
        actions.add(new Action(++seq, id, kind, next == null ? 0 : next.endAt, next == null ? 0 : next.remainingMs));
        return true;
    }

    /**
     * The app's timers replace the ones here. Actions up to `ack` are part of them; a timer with a later action keeps
     * its state from here. Returns the timers whose message is due: ended, over for the app as well, and it rang for
     * none of them (`rang`). A timer leaves the board either with its message or because the app rang, so it never does
     * both and never neither, however alarm, tick and a change between fore- and background overlap.
     */
    List<Entry> sync(List<Entry> current, Set<String> rang, long ack, long now) {
        Iterator<Action> it = actions.iterator();
        while (it.hasNext()) if (it.next().seq <= ack) it.remove();
        Set<String> open = new HashSet<>();
        for (Action a : actions) open.add(a.id);

        Map<String, Entry> next = new LinkedHashMap<>();
        for (Entry t : timers.values()) if (open.contains(t.id)) next.put(t.id, t);
        for (Entry t : current) {
            if (open.contains(t.id)) continue;
            // Ended and gone from here: the message is out, the app just hasn't ticked since.
            if (t.running && t.endAt <= now && !timers.containsKey(t.id)) continue;
            next.put(t.id, t);
        }
        List<Entry> finished = new ArrayList<>();
        for (Entry t : timers.values()) {
            if (!next.containsKey(t.id) && t.running && t.endAt <= now && !rang.contains(t.id)) finished.add(t);
        }
        timers.clear();
        timers.putAll(next);
        return finished;
    }

    /** The timer ended at its time: takes it off the board. Null when it is gone, paused or not due yet. */
    Entry finish(String id, long now) {
        Entry t = timers.get(id);
        if (t == null || !t.running || t.endAt > now) return null;
        return timers.remove(id);
    }

    /** Signed in as someone else without a sign-out getting here, e.g. because the app was killed right then. */
    boolean belongsToAnother(String user) {
        return owner != null && !owner.equals(user);
    }

    /** Signed out: nothing of this user may stay. */
    void clear() {
        timers.clear();
        actions.clear();
        owner = null;
    }

    /** m:ss, from an hour on h:mm:ss. Rounded up like in the app (src/timers/format.ts). */
    static String formatRemaining(long ms) {
        long total = (Math.max(0, ms) + 999) / 1000;
        long h = total / 3600;
        long m = (total % 3600) / 60;
        long s = total % 60;
        return h > 0 ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
    }

    private static String pad(long n) {
        return n < 10 ? "0" + n : Long.toString(n);
    }
}
