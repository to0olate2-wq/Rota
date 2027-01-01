package app.falak.rota

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.util.Log
import android.view.View
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import androidx.core.content.FileProvider
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException

/** Shows the rota screens from the app's own assets and gives them storage, files and sharing. */
class MainActivity : Activity() {

    internal lateinit var web: WebView
    private lateinit var store: Store
    private var picking: ValueCallback<Array<Uri>>? = null
    private var pending: String? = null // file waiting for the user to choose where to save it

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        store = Store.get(this)
        pending = state?.getString(PENDING)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true // only the app's own pages ever load, see Pages below
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.textZoom = 100
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            setBackgroundColor(getColor(R.color.page))
            webViewClient = Pages()
            webChromeClient = Picker()
            addJavascriptInterface(Host(), "RotaHost")
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.icon))
            addView(web)
        }
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 35) root.setOnApplyWindowInsetsListener { v, i ->
            val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsets.CONSUMED
        }
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
        }
        web.loadUrl(START)
    }

    @SuppressLint("GestureBackNavigation") // only reached before Android 13, which has no callback above
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = goBack()

    /** The page closes its dialog or steps back first. At the start screen the app just leaves. */
    private fun goBack() = web.evaluateJavascript("!!(window.appBack && window.appBack())") {
        if (it != "true") moveTaskToBack(true)
    }

    override fun onPause() {
        super.onPause()
        store.flush()
    }

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        out.putString(PENDING, pending)
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        val uri = data?.data?.takeIf { result == RESULT_OK }
        if (request == PICK) {
            picking?.onReceiveValue(if (uri == null) emptyArray() else arrayOf(uri))
            picking = null
        } else if (request == SAVE) {
            val name = pending
            pending = null
            if (uri != null && name != null) Thread {
                val ok = try {
                    val target = contentResolver.openOutputStream(uri, "wt") ?: throw IOException("no stream")
                    target.use { o -> File(outDir(), name).inputStream().use { it.copyTo(o) } }
                    true
                } catch (e: Exception) {
                    Log.w(TAG, "save failed", e)
                    false
                }
                runOnUiThread { toast(if (ok) R.string.saved else R.string.not_saved) }
            }.start()
        }
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
    private fun outDir() = File(cacheDir, "out").apply { mkdirs() }

    /** What the page can ask the phone for. Called on a background thread. */
    private inner class Host {
        @JavascriptInterface
        fun load(): String = store.read()

        @JavascriptInterface
        fun save(text: String): Boolean = store.write(text)

        @JavascriptInterface
        fun copy(text: String) = runOnUiThread {
            getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Rota", text))
        }

        /** Returns "" when all is well, or a message to show. */
        @JavascriptInterface
        fun file(name: String, base64: String, how: String): String {
            val safe = name.replace(Regex("[^\\p{L}\\p{N} ._-]"), "")
            val type = TYPES[safe.substringAfterLast('.')] ?: return "This kind of file is not supported."
            val file = try {
                outDir().listFiles()?.forEach { it.delete() }
                File(outDir(), safe).apply { writeBytes(Base64.decode(base64, Base64.DEFAULT)) }
            } catch (e: IOException) {
                Log.w(TAG, "no room", e)
                return "The file could not be made. Check the free space on your phone."
            }
            runOnUiThread { if (how == "send") send(file, type) else choosePlace(safe, type) }
            return ""
        }
    }

    private fun send(file: File, type: String) {
        val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
        val share = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        share.clipData = ClipData.newRawUri(null, uri)
        startActivity(Intent.createChooser(share, getString(R.string.send)))
    }

    @Suppress("DEPRECATION")
    private fun choosePlace(name: String, type: String) {
        pending = name
        val ask = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type).putExtra(Intent.EXTRA_TITLE, name)
        try {
            startActivityForResult(ask, SAVE)
        } catch (_: ActivityNotFoundException) {
            toast(R.string.not_saved)
        }
    }

    /** Serves the bundled files. Anything else gets an empty answer and never reaches a network. */
    private inner class Pages : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val path = request.url.path.orEmpty().trimStart('/')
            if (request.url.host == HOST_NAME && ".." !in path) try {
                val type = when (path.substringAfterLast('.')) {
                    "html" -> "text/html"
                    "js" -> "text/javascript"
                    "woff2" -> "font/woff2"
                    else -> "application/octet-stream"
                }
                return WebResourceResponse(type, if (type.startsWith("text")) "utf-8" else null, assets.open(path))
            } catch (_: IOException) {
                // falls through to the empty answer
            }
            return WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != HOST_NAME

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate() // the last saved state is on disk, so nothing is lost
            return true
        }
    }

    private inner class Picker : WebChromeClient() {
        @Suppress("DEPRECATION")
        override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            picking?.onReceiveValue(null)
            picking = done
            return try {
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK)
                true
            } catch (_: ActivityNotFoundException) {
                picking = null
                false
            }
        }
    }

    private companion object {
        const val TAG = "Rota"
        const val HOST_NAME = "rota.local"
        const val START = "https://$HOST_NAME/index.html"
        const val PENDING = "pending"
        const val PICK = 1
        const val SAVE = 2
        val TYPES = mapOf(
            "xlsx" to "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "pdf" to "application/pdf",
            "png" to "image/png",
            "json" to "application/json",
        )
    }
}
