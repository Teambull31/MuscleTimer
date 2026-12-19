package com.teambull.muscletimer.timer;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * JS API (see native.js):
 *   start({ tag, endAt, total, label })  endAt = epoch ms, total = seconds (for the progress ring)
 *   stop({ tag })
 *   adjust({ tag, deltaSec })  -> { endAt, total }
 *   getState({ tag })          -> { endAt?, total?, label? }  (empty when nothing runs)
 *   event "changed" { tag }    fired on finish, stop or adjust, including from the notification buttons
 * tag is "rest" (RPE / feeling timer) or "free" (free timer).
 */
@CapacitorPlugin(
    name = "RestTimer",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class RestTimerPlugin extends Plugin {

    private static RestTimerPlugin instance;

    @Override
    public void load() {
        instance = this;
        TimerScheduler.createChannels(getContext());
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        doStart(call); // even if refused: the alarm still fires and vibrates
    }

    private void doStart(PluginCall call) {
        String tag = call.getString("tag", "rest");
        // Not call.getDouble/getInt: an epoch-ms timestamp arrives as a Long, which PluginCall.getDouble ignores (returns null)
        long endAt = call.getData().optLong("endAt", 0);
        int total = call.getData().optInt("total", 0);
        if (endAt <= 0 || total <= 0) {
            call.reject("endAt and total are required");
            return;
        }
        TimerScheduler.schedule(getContext(), tag, endAt, total, call.getString("label", "Repos"));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TimerScheduler.cancel(getContext(), call.getString("tag", "rest"));
        call.resolve();
    }

    @PluginMethod
    public void adjust(PluginCall call) {
        String tag = call.getString("tag", "rest");
        long endAt = TimerScheduler.adjust(getContext(), tag, call.getInt("deltaSec", 0));
        if (endAt < 0) {
            call.reject("no running timer");
            return;
        }
        call.resolve(toJs(TimerScheduler.read(getContext(), tag)));
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(toJs(TimerScheduler.read(getContext(), call.getString("tag", "rest"))));
    }

    private static JSObject toJs(TimerScheduler.State s) {
        JSObject ret = new JSObject();
        if (s != null) {
            ret.put("endAt", s.endAt);
            ret.put("total", s.total);
            ret.put("label", s.label);
        }
        return ret;
    }

    /** Tells the JS to re-read the state. No-op when the WebView is not running. */
    static void emitChanged(String tag) {
        RestTimerPlugin p = instance;
        if (p == null) return;
        JSObject data = new JSObject();
        data.put("tag", tag);
        p.notifyListeners("changed", data);
    }
}
