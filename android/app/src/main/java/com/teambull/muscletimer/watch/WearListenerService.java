package com.teambull.muscletimer.watch;

import android.os.Build;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.PutDataMapRequest;
import com.google.android.gms.wearable.Wearable;
import com.google.android.gms.wearable.WearableListenerService;

/**
 * Receives the watch's messages, even when the phone app is closed (Google Play services starts this service).
 * Paths are mirrored in the watch app (wear/.../MainActivity.kt, object Paths).
 *
 * Phase 3 spike: answers a ping with a pong (watch -> phone -> watch messages) and writes a DataItem
 * (phone -> watch), so both directions are proven on the real devices.
 */
public class WearListenerService extends WearableListenerService {

    static final String PATH_PING = "/muscletimer/ping";
    static final String PATH_PONG = "/muscletimer/pong";
    static final String PATH_SPIKE = "/muscletimer/spike";

    @Override
    public void onMessageReceived(MessageEvent event) {
        if (!PATH_PING.equals(event.getPath())) return;
        Wearable.getMessageClient(this).sendMessage(event.getSourceNodeId(), PATH_PONG, new byte[0]);
        PutDataMapRequest req = PutDataMapRequest.create(PATH_SPIKE);
        req.getDataMap().putLong("at", System.currentTimeMillis()); // changes every time, so the watch is notified
        req.getDataMap().putString("model", Build.MODEL);
        Wearable.getDataClient(this).putDataItem(req.asPutDataRequest().setUrgent());
    }
}
