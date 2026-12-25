package io.github.p1umpudding.foodly;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/**
 * Buttons of the timer notifications, the alarm at a timer's end, and what makes Android forget both: a restart of the
 * phone and an app update (#656). Runs with or without the app.
 */
public class TimerReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        Uri data = intent.getData();
        String id = data == null ? null : data.getSchemeSpecificPart();
        switch (action) {
            case TimerBoard.PAUSE:
            case TimerBoard.RESUME:
            case TimerBoard.STOP:
                if (TimerNotifications.tap(context, id, action)) TimerNotificationsPlugin.tapped();
                break;
            case TimerNotifications.ACTION_ALARM:
                TimerNotifications.alarm(context, id, TimerNotificationsPlugin.appRings());
                break;
            case TimerNotifications.ACTION_DISMISSED:
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
                TimerNotifications.restore(context);
                break;
            default:
        }
    }
}
