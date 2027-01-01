package app.falak.rota

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * All answers and rotas, in one private file. Typing saves on every key, so writes are gathered
 * for a moment and done off the screen's thread. AtomicFile keeps the old copy if a write is cut off.
 */
internal class Store(file: File) {
    private val disk = AtomicFile(file)
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val lock = Any()
    private var waiting: String? = null
    @Volatile private var healthy = true

    fun read(): String {
        synchronized(lock) { waiting }?.let { return it }
        return try {
            String(disk.readFully(), Charsets.UTF_8)
        } catch (_: FileNotFoundException) {
            ""
        }
    }

    /** False when the last write to disk failed, so the page can tell the user. */
    fun write(text: String): Boolean {
        val first = synchronized(lock) { (waiting == null).also { waiting = text } }
        if (first) worker.schedule(::drain, 250, TimeUnit.MILLISECONDS)
        return healthy
    }

    /** Called when the app leaves the screen: after this returns, everything is on disk. */
    fun flush() {
        worker.submit(::drain).get(3, TimeUnit.SECONDS)
    }

    private fun drain() {
        val text = synchronized(lock) { waiting } ?: return
        healthy = try {
            val out = disk.startWrite()
            try {
                out.write(text.toByteArray(Charsets.UTF_8))
                disk.finishWrite(out)
                true
            } catch (e: IOException) {
                disk.failWrite(out)
                throw e
            }
        } catch (e: IOException) {
            Log.w("Rota", "could not save", e)
            false
        }
        val more = synchronized(lock) { if (waiting === text) { waiting = null; false } else true }
        if (more) drain()
    }

    companion object {
        @Volatile private var one: Store? = null
        fun get(context: Context): Store = one ?: synchronized(this) {
            one ?: Store(File(context.applicationContext.filesDir, "rota.json")).also { one = it }
        }
    }
}
