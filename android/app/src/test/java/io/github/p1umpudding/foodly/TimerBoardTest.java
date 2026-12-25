package io.github.p1umpudding.foodly;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import org.junit.Before;
import org.junit.Test;

/** Runs on the JVM: cd android && ./gradlew :app:testDebugUnitTest */
public class TimerBoardTest {

    private static final long NOW = 1_800_000_000_000L;
    private static final Set<String> NONE = Collections.emptySet();

    private final TimerBoard board = new TimerBoard();

    private static TimerBoard.Entry running(String id, long endAt) {
        return new TimerBoard.Entry(id, "Nudeln", true, endAt, 0, 600_000);
    }

    private static TimerBoard.Entry paused(String id, long remainingMs) {
        return new TimerBoard.Entry(id, "Nudeln", false, 0, remainingMs, 600_000);
    }

    private List<TimerBoard.Entry> sync(long ack, TimerBoard.Entry... timers) {
        return board.sync(Arrays.asList(timers), NONE, ack, NOW);
    }

    @Before
    public void twoTimers() {
        sync(0, running("a", NOW + 60_000), paused("b", 30_000));
    }

    @Test
    public void formatsTheRemainingTime() {
        assertEquals("4:32", TimerBoard.formatRemaining(272_000));
        // Rounded up like in the app.
        assertEquals("4:32", TimerBoard.formatRemaining(271_001));
        assertEquals("0:05", TimerBoard.formatRemaining(5_000));
        assertEquals("1:00:00", TimerBoard.formatRemaining(3_599_500));
        assertEquals("2:05:09", TimerBoard.formatRemaining(7_509_000));
        assertEquals("0:00", TimerBoard.formatRemaining(-1));
    }

    @Test
    public void namesTheTimer() {
        assertEquals("pausiert · 0:30", paused("b", 30_000).pausedText());
        assertEquals("Nudeln ist fertig", running("a", 0).finishedText());
        TimerBoard.Entry unnamed = new TimerBoard.Entry("c", "  ", true, 0, 0, 0);
        assertEquals("Timer", unnamed.title());
        assertEquals("Timer ist fertig", unnamed.finishedText());
    }

    @Test
    public void pausesAndResumesWithTheTimeLeft() {
        assertTrue(board.tap("a", TimerBoard.PAUSE, NOW + 20_000));
        assertFalse(board.timers.get("a").running);
        assertEquals(40_000, board.timers.get("a").remainingMs);
        assertEquals(600_000, board.timers.get("a").durationMs);
        // A second tap before the notification was redrawn.
        assertFalse(board.tap("a", TimerBoard.PAUSE, NOW + 20_100));

        assertTrue(board.tap("a", TimerBoard.RESUME, NOW + 500_000));
        assertTrue(board.timers.get("a").running);
        assertEquals(NOW + 540_000, board.timers.get("a").endAt);

        assertEquals(2, board.actions.size());
        assertEquals(TimerBoard.PAUSE, board.actions.get(0).kind);
        assertEquals(40_000, board.actions.get(0).remainingMs);
        assertEquals(NOW + 540_000, board.actions.get(1).endAt);
        assertEquals(2, board.actions.get(1).seq);
    }

    @Test
    public void stopsRunningAndPausedTimers() {
        assertTrue(board.tap("a", TimerBoard.STOP, NOW));
        assertTrue(board.tap("b", TimerBoard.STOP, NOW));
        assertTrue(board.timers.isEmpty());
        assertFalse(board.tap("a", TimerBoard.STOP, NOW));
        // The alarm that was already on its way finds nothing.
        assertNull(board.finish("a", NOW + 60_000));
    }

    @Test
    public void leavesATimerThatHasJustEndedToItsAlarm() {
        assertFalse(board.tap("a", TimerBoard.PAUSE, NOW + 60_000));
        assertEquals("a", board.finish("a", NOW + 60_000).id);
        assertNull(board.finish("a", NOW + 60_000));
    }

    @Test
    public void finishesOnlyRunningTimersThatAreDue() {
        assertNull(board.finish("a", NOW + 59_999));
        assertNull(board.finish("b", NOW + 60_000));
        assertEquals(2, board.timers.size());
    }

    @Test
    public void anOlderStateOfTheAppDoesNotUndoATap() {
        board.tap("a", TimerBoard.PAUSE, NOW + 20_000);
        board.tap("b", TimerBoard.STOP, NOW + 20_000);
        sync(0, running("a", NOW + 60_000), paused("b", 30_000), running("c", NOW + 90_000));
        assertFalse(board.timers.get("a").running);
        assertFalse(board.timers.containsKey("b"));
        assertTrue(board.timers.containsKey("c"));
        assertEquals(2, board.actions.size());

        // The app has the pause, not yet the stop.
        sync(1, running("a", NOW + 99_000), paused("b", 30_000));
        assertEquals(NOW + 99_000, board.timers.get("a").endAt);
        assertFalse(board.timers.containsKey("b"));
        assertFalse(board.timers.containsKey("c"));

        sync(2, running("a", NOW + 99_000));
        assertTrue(board.actions.isEmpty());
    }

    private List<TimerBoard.Entry> syncAt(long now, Set<String> rang, TimerBoard.Entry... timers) {
        return board.sync(Arrays.asList(timers), rang, 0, now);
    }

    @Test
    public void ringsOnceForATimerThatEndedWithoutTheApp() {
        // The app saw it end in the background, or only on its return or start: gone there, but it didn't ring.
        List<TimerBoard.Entry> finished = syncAt(NOW + 60_100, NONE);
        assertEquals(1, finished.size());
        assertEquals("a", finished.get(0).id);
        assertTrue(syncAt(NOW + 60_200, NONE).isEmpty());
        assertNull(board.finish("a", NOW + 60_300));
    }

    @Test
    public void staysSilentWhenTheAppRangOrTheTimerWasRemovedBefore() {
        assertTrue(syncAt(NOW + 60_100, Collections.singleton("a")).isEmpty());
        sync(0, running("a", NOW + 60_000));
        assertTrue(syncAt(NOW + 59_000, NONE).isEmpty());
    }

    @Test
    public void anAppThatHasNotTickedYetDoesNotBringAFinishedTimerBack() {
        assertEquals("a", board.finish("a", NOW + 60_000).id);
        assertTrue(syncAt(NOW + 60_100, NONE, running("a", NOW + 60_000)).isEmpty());
        assertFalse(board.timers.containsKey("a"));
        // Started again, it counts.
        syncAt(NOW + 60_200, NONE, running("a", NOW + 120_200));
        assertTrue(board.timers.containsKey("a"));
    }

    @Test
    public void keepsAnEndedTimerWhoseAlarmIsStillDue() {
        assertTrue(syncAt(NOW + 60_100, NONE, running("a", NOW + 60_000)).isEmpty());
        assertEquals("a", board.finish("a", NOW + 60_100).id);
    }

    @Test
    public void redrawsOnlyWhatLooksDifferent() {
        assertTrue(running("a", NOW).showsLike(running("a", NOW)));
        assertFalse(running("a", NOW).showsLike(null));
        assertFalse(running("a", NOW).showsLike(running("a", NOW + 1)));
        assertFalse(paused("a", 1000).showsLike(paused("a", 2000)));
        assertFalse(paused("a", 0).showsLike(running("a", 0)));
    }

    @Test
    public void keepsCountingActionsAfterASignOut() {
        assertFalse(board.belongsToAnother("1"));
        board.owner = "1";
        assertFalse(board.belongsToAnother("1"));
        assertTrue(board.belongsToAnother("2"));
        board.tap("a", TimerBoard.STOP, NOW);
        board.clear();
        assertNull(board.owner);
        assertTrue(board.timers.isEmpty());
        assertTrue(board.actions.isEmpty());
        sync(0, running("a", NOW + 60_000));
        board.tap("a", TimerBoard.STOP, NOW);
        assertEquals(2, board.actions.get(0).seq);
    }
}
