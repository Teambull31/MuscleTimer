package com.teambull.muscletimer.wear

import android.os.Bundle
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Node
import com.google.android.gms.wearable.Wearable
import java.text.DateFormat
import java.util.Date

/** Data Layer paths, mirrored in the phone app (watch/WearListenerService.java). */
object Paths {
    const val PING = "/muscletimer/ping"
    const val PONG = "/muscletimer/pong"
    const val SPIKE = "/muscletimer/spike"
}

/**
 * Connection test (phase 3 spike): proves both Data Layer directions work between this watch and the phone
 * before the tiles are built on top of them.
 *  - watch -> phone: MessageClient ping, answered by a pong message
 *  - phone -> watch: the phone also writes a DataItem, delivered here through DataClient
 */
class MainActivity : ComponentActivity(), MessageClient.OnMessageReceivedListener, DataClient.OnDataChangedListener {

    private var phone: Node? = null
    private var phoneText by mutableStateOf("Recherche du téléphone…")
    private var pingText by mutableStateOf("")
    private var dataText by mutableStateOf("")
    private var sentAt = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Column(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 20.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(phoneText, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = ::ping) { Text("Ping téléphone") }
                    Spacer(Modifier.height(8.dp))
                    Text(pingText, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
                    Text(dataText, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        Wearable.getMessageClient(this).addListener(this)
        Wearable.getDataClient(this).addListener(this)
        findPhone()
    }

    override fun onPause() {
        Wearable.getMessageClient(this).removeListener(this)
        Wearable.getDataClient(this).removeListener(this)
        super.onPause()
    }

    private fun findPhone() {
        Wearable.getNodeClient(this).connectedNodes
            .addOnSuccessListener { nodes ->
                phone = nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull()
                phoneText = phone?.let { "Téléphone : ${it.displayName}" } ?: "Aucun téléphone connecté"
            }
            .addOnFailureListener { e -> phoneText = "Data Layer indisponible : ${e.message}" }
    }

    private fun ping() {
        val node = phone ?: return findPhone()
        sentAt = SystemClock.elapsedRealtime()
        pingText = "Ping envoyé…"
        Wearable.getMessageClient(this).sendMessage(node.id, Paths.PING, ByteArray(0))
            .addOnFailureListener { e -> pingText = "Échec de l'envoi : ${e.message}" }
    }

    override fun onMessageReceived(event: MessageEvent) {
        if (event.path == Paths.PONG) pingText = "Pong reçu en ${SystemClock.elapsedRealtime() - sentAt} ms"
    }

    override fun onDataChanged(events: DataEventBuffer) {
        // The buffer is released after this call: copy what we need now
        for (event in events) {
            if (event.type != DataEvent.TYPE_CHANGED || event.dataItem.uri.path != Paths.SPIKE) continue
            val map = DataMapItem.fromDataItem(event.dataItem).dataMap
            val at = DateFormat.getTimeInstance().format(Date(map.getLong("at")))
            dataText = "Données de ${map.getString("model")} reçues à $at"
        }
    }
}
