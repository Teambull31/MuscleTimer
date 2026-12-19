package com.teambull.muscletimer.timer;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.teambull.muscletimer.MainActivity;
import com.teambull.muscletimer.R;

/**
 * Rest timer without any running service.
 *
 * The end of the rest is an AlarmManager.setAlarmClock() alarm: it is the only alarm type that Doze and
 * OEM battery savers deliver on time. While the rest runs, a silent ongoing notification shows a countdown
 * that the system itself renders (chronometer), so nothing of ours has to stay alive.
 * State (end time, total, label) lives in SharedPreferences so the receiver, the plugin and the JS
 * can all read it after the process was killed.
 */
public final class TimerScheduler {

    static final String CHANNEL_RUNNING = "rest_running";
    // Channels are immutable once created: "rest_done" had the system notification sound, replaced by our beep
    static final String CHANNEL_DONE = "rest_end";
    static final String ACTION_FIRE = "com.teambull.muscletimer.timer.FIRE";
    static final String ACTION_STOP = "com.teambull.muscletimer.timer.STOP";
    static final String ACTION_PLUS = "com.teambull.muscletimer.timer.PLUS";
    static final String ACTION_MINUS = "com.teambull.muscletimer.timer.MINUS";
    static final String EXTRA_TAG = "tag";
    static final int ADJUST_STEP_SEC = 15;

    private static final String PREFS = "rest_timer";
    private static final long[] VIBRATION = { 0, 400, 200, 400, 200, 400 };

    private TimerScheduler() {}

    /** A running timer, or null. */
    public static final class State {
        public final long endAt;
        public final int total;
        public final String label;

        State(long endAt, int total, String label) {
            this.endAt = endAt;
            this.total = total;
            this.label = label;
        }
    }

    static void createChannels(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        NotificationChannel running = new NotificationChannel(CHANNEL_RUNNING, "Repos en cours", NotificationManager.IMPORTANCE_LOW);
        running.setShowBadge(false);
        NotificationChannel done = new NotificationChannel(CHANNEL_DONE, "Fin de repos", NotificationManager.IMPORTANCE_HIGH);
        done.enableVibration(true);
        done.setVibrationPattern(VIBRATION);
        done.setSound(null, null); // the sound is beep(), on the media volume
        nm.deleteNotificationChannel("rest_done");
        nm.createNotificationChannel(running);
        nm.createNotificationChannel(done);
    }

    // ---- state ----

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static State read(Context ctx, String tag) {
        SharedPreferences p = prefs(ctx);
        long endAt = p.getLong(tag + ".endAt", 0);
        if (endAt == 0) return null;
        return new State(endAt, p.getInt(tag + ".total", 0), p.getString(tag + ".label", ""));
    }

    private static void write(Context ctx, String tag, long endAt, int total, String label) {
        prefs(ctx).edit().putLong(tag + ".endAt", endAt).putInt(tag + ".total", total).putString(tag + ".label", label).apply();
    }

    private static void clear(Context ctx, String tag) {
        prefs(ctx).edit().remove(tag + ".endAt").remove(tag + ".total").remove(tag + ".label").apply();
    }

    // ---- operations ----

    public static void schedule(Context ctx, String tag, long endAt, int total, String label) {
        write(ctx, tag, endAt, total, label);
        setAlarm(ctx, tag, endAt);
        postRunning(ctx, tag, endAt, label);
    }

    public static void cancel(Context ctx, String tag) {
        clear(ctx, tag);
        ctx.getSystemService(AlarmManager.class).cancel(broadcast(ctx, tag, ACTION_FIRE));
        NotificationManagerCompat.from(ctx).cancel(notificationId(tag));
        RestTimerPlugin.emitChanged(tag);
    }

    /** Moves the end of a running timer by deltaSec. Returns the new end time, or -1 if nothing runs. */
    public static long adjust(Context ctx, String tag, int deltaSec) {
        State s = read(ctx, tag);
        if (s == null) return -1;
        long endAt = Math.max(System.currentTimeMillis() + 1000, s.endAt + deltaSec * 1000L);
        int total = Math.max(1, s.total + deltaSec);
        schedule(ctx, tag, endAt, total, s.label);
        RestTimerPlugin.emitChanged(tag);
        return endAt;
    }

    /** Called by the alarm. */
    static void fire(Context ctx, String tag) {
        State s = read(ctx, tag);
        clear(ctx, tag);
        boolean isFree = "free".equals(tag);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DONE)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setContentTitle(isFree ? "Timer terminé !" : "Repos terminé !")
            .setContentText(s != null ? s.label : "")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setTimeoutAfter(2 * 60 * 1000)
            .setContentIntent(openApp(ctx));
        // Same id as the countdown: the "done" notification replaces it
        if (!notify(ctx, tag, b)) vibrate(ctx); // notifications refused: still buzz
        RestTimerPlugin.emitChanged(tag);
    }

    /**
     * The PWA's double beep (880 Hz, 2 × 200 ms, 200 ms apart), on the media volume like the PWA:
     * it plays in silent/vibrate mode and in headphones. Calls done once the track is released.
     */
    static void beep(Runnable done) {
        int rate = 44100, len = rate / 5; // 200 ms
        short[] pcm = new short[len * 3];
        for (int i = 0; i < len; i++) {
            double gain = 0.6 * Math.pow(0.01 / 0.6, (double) i / len); // same exponential ramp as the PWA
            short v = (short) (Math.sin(2 * Math.PI * 880 * i / rate) * gain * Short.MAX_VALUE);
            pcm[i] = v;
            pcm[i + 2 * len] = v;
        }
        try {
            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build())
                .setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(pcm.length * 2)
                .build();
            track.write(pcm, 0, pcm.length);
            track.play();
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                track.release();
                done.run();
            }, 800);
        } catch (RuntimeException e) { // no audio output available: the vibration is enough
            done.run();
        }
    }

    // ---- helpers ----

    private static void setAlarm(Context ctx, String tag, long endAt) {
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        PendingIntent fire = broadcast(ctx, tag, ACTION_FIRE);
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(endAt, openApp(ctx)), fire);
        } else {
            // Exact alarms revoked by the user: late by up to a few minutes in Doze, but still delivered
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, fire);
        }
    }

    private static void postRunning(Context ctx, String tag, long endAt, String label) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_RUNNING)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setContentTitle(label)
            .setContentText("Fin à " + android.text.format.DateFormat.getTimeFormat(ctx).format(new java.util.Date(endAt)))
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setWhen(endAt)
            .setShowWhen(true)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp(ctx))
            .addAction(0, "−15 s", broadcast(ctx, tag, ACTION_MINUS))
            .addAction(0, "+15 s", broadcast(ctx, tag, ACTION_PLUS))
            .addAction(0, "Stop", broadcast(ctx, tag, ACTION_STOP));
        notify(ctx, tag, b);
    }

    private static boolean notify(Context ctx, String tag, NotificationCompat.Builder b) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return false;
        try {
            nm.notify(notificationId(tag), b.build());
            return true;
        } catch (SecurityException e) { // POST_NOTIFICATIONS revoked between the check and the call
            return false;
        }
    }

    private static void vibrate(Context ctx) {
        Vibrator v = ctx.getSystemService(Vibrator.class);
        if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createWaveform(VIBRATION, -1));
    }

    private static int notificationId(String tag) {
        return "free".equals(tag) ? 1002 : 1001;
    }

    private static PendingIntent broadcast(Context ctx, String tag, String action) {
        Intent i = new Intent(ctx, RestAlarmReceiver.class).setAction(action).putExtra(EXTRA_TAG, tag);
        // PendingIntents differ by action already (extras are ignored), the request code separates the tags
        return PendingIntent.getBroadcast(ctx, notificationId(tag), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
