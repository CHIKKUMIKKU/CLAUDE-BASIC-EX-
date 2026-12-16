package com.snagly.browser

import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import android.widget.Toast
import org.json.JSONObject
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.WebExtension
import java.io.BufferedOutputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Receives native messages from the extension (browser.runtime.sendNativeMessage("browser", ...))
 * and writes the file into  Downloads/Snagly  via MediaStore.
 * Protocol: open -> chunk* -> close   (or abort)
 */
class DownloadBridge(private val ctx: Context, private val ui: Handler) : WebExtension.MessageDelegate {

    private class Out(val uri: Uri, val os: OutputStream, val name: String)

    private val outs = ConcurrentHashMap<String, Out>()
    private val io = Executors.newSingleThreadExecutor()

    override fun onMessage(
        nativeApp: String,
        message: Any,
        sender: WebExtension.MessageSender
    ): GeckoResult<Any>? {
        val json = message as? JSONObject
            ?: return GeckoResult.fromValue<Any>(JSONObject().put("error", "bad message"))
        val result = GeckoResult<Any>()
        io.execute {
            val reply: JSONObject = try {
                handle(json)
            } catch (t: Throwable) {
                JSONObject().put("error", t.message ?: t.toString())
            }
            result.complete(reply)
        }
        return result
    }

    private fun handle(j: JSONObject): JSONObject {
        return when (j.optString("op")) {
            "open" -> {
                val name = sanitize(j.optString("name", "video.mp4"))
                var mime = j.optString("mime").substringBefore(';').trim()
                if (mime.isEmpty() || mime == "application/octet-stream") {
                    val ext = name.substringAfterLast('.', "").lowercase()
                    mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
                }
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, "Download/Snagly")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("cannot create file")
                val os = ctx.contentResolver.openOutputStream(uri)
                    ?: throw IllegalStateException("cannot open file")
                val id = UUID.randomUUID().toString()
                outs[id] = Out(uri, BufferedOutputStream(os, 256 * 1024), name)
                JSONObject().put("id", id).put("path", "Download/Snagly/$name")
            }
            "chunk" -> {
                val o = outs[j.getString("id")] ?: throw IllegalStateException("unknown id")
                o.os.write(Base64.decode(j.getString("b64"), Base64.DEFAULT))
                JSONObject().put("ok", true)
            }
            "close" -> {
                val o = outs.remove(j.getString("id")) ?: throw IllegalStateException("unknown id")
                o.os.flush(); o.os.close()
                val v = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
                ctx.contentResolver.update(o.uri, v, null, null)
                ui.post { Toast.makeText(ctx, "Saved: Downloads/Snagly/${o.name}", Toast.LENGTH_LONG).show() }
                JSONObject().put("ok", true)
            }
            "abort" -> {
                val o = outs.remove(j.optString("id"))
                if (o != null) {
                    runCatching { o.os.close() }
                    runCatching { ctx.contentResolver.delete(o.uri, null, null) }
                }
                JSONObject().put("ok", true)
            }
            "show" -> {
                ui.post {
                    runCatching {
                        ctx.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }
                JSONObject().put("ok", true)
            }
            else -> JSONObject().put("error", "unknown op")
        }
    }

    private fun sanitize(n: String): String {
        val s = n.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().take(120)
        return if (s.isEmpty()) "video.mp4" else s
    }
}
