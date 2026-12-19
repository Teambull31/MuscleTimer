package com.teambull.muscletimer.timer;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarm end and notification buttons (−15 s, +15 s, Stop). Runs even if the app process was killed. */
public class RestAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String tag = intent.getStringExtra(TimerScheduler.EXTRA_TAG);
        String action = intent.getAction();
        if (tag == null || action == null) return;
        switch (action) {
            case TimerScheduler.ACTION_FIRE:
                TimerScheduler.fire(ctx, tag);
                PendingResult pending = goAsync(); // keeps the alarm's wakelock until the beep has played
                TimerScheduler.beep(pending::finish);
                break;
            case TimerScheduler.ACTION_STOP:
                TimerScheduler.cancel(ctx, tag);
                break;
            case TimerScheduler.ACTION_PLUS:
                TimerScheduler.adjust(ctx, tag, TimerScheduler.ADJUST_STEP_SEC);
                break;
            case TimerScheduler.ACTION_MINUS:
                TimerScheduler.adjust(ctx, tag, -TimerScheduler.ADJUST_STEP_SEC);
                break;
        }
    }
}
