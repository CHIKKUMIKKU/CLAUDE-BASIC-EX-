package com.snagly.browser

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension

class MainActivity : AppCompatActivity() {

    companion object {
        const val TAG = "SnaglyBrowser"
        const val EXT_ID = "snagly@snagly.local"
        const val EXT_URI = "resource://android/assets/snagly/"
        const val HOME = "https://www.google.com"
        private var sRuntime: GeckoRuntime? = null
    }

    private lateinit var runtime: GeckoRuntime
    private lateinit var geckoView: GeckoView
    private lateinit var popupView: GeckoView
    private lateinit var urlBar: EditText
    private lateinit var btnExt: ImageButton
    private lateinit var progress: ProgressBar
    private lateinit var toolbar: View
    private lateinit var popupScrim: FrameLayout
    private lateinit var popupSheet: FrameLayout

    private val ui = Handler(Looper.getMainLooper())
    private var session: GeckoSession? = null
    private val retired = ArrayList<GeckoSession>()
    private var popupSession: GeckoSession? = null
    private var extension: WebExtension? = null
    private var browserAction: WebExtension.Action? = null
    private var canGoBack = false
    private lateinit var bridge: DownloadBridge

    // ---------------------------------------------------------------- lifecycle

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, true)
        setContentView(R.layout.activity_main)

        geckoView = findViewById(R.id.geckoView)
        popupView = findViewById(R.id.popupView)
        urlBar = findViewById(R.id.urlBar)
        btnExt = findViewById(R.id.btnExt)
        progress = findViewById(R.id.progress)
        toolbar = findViewById(R.id.toolbar)
        popupScrim = findViewById(R.id.popupScrim)
        popupSheet = findViewById(R.id.popupSheet)
        popupSheet.layoutParams.height = (resources.displayMetrics.heightPixels * 0.78).toInt()

        bridge = DownloadBridge(applicationContext, ui)

        runtime = sRuntime ?: GeckoRuntime.create(
            applicationContext,
            GeckoRuntimeSettings.Builder()
                .remoteDebuggingEnabled(true)
                .consoleOutput(true)
                .build()
        ).also { sRuntime = it }

        // toolbar
        findViewById<ImageButton>(R.id.btnBack).setOnClickListener { goBack() }
        findViewById<ImageButton>(R.id.btnReload).setOnClickListener { session?.reload() }
        urlBar.setOnEditorActionListener { v, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                load(v.text.toString()); true
            } else false
        }
        btnExt.setOnClickListener {
            val a = browserAction
            if (a == null) Toast.makeText(this, "Extension loading…", Toast.LENGTH_SHORT).show() else a.click()
        }
        popupScrim.setOnClickListener { closePopup() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    popupScrim.visibility == View.VISIBLE -> closePopup()
                    canGoBack -> session?.goBack()
                    else -> finish()
                }
            }
        })

        // main session
        val s = GeckoSession()
        wire(s)
        s.open(runtime)
        geckoView.setSession(s)
        session = s

        installExtension()

        val start = intent?.dataString ?: HOME
        s.loadUri(start)
    }

    // ---------------------------------------------------------------- extension

    private fun installExtension() {
        val wec = runtime.webExtensionController
        val prefs = getSharedPreferences("snagly", Context.MODE_PRIVATE)
        val appVer = packageManager.getPackageInfo(packageName, 0).let {
            @Suppress("DEPRECATION") it.versionCode
        }
        val install = {
            wec.ensureBuiltIn(EXT_URI, EXT_ID).accept(
                { ext -> if (ext != null) onExtensionReady(ext) },
                { t -> Log.e(TAG, "ensureBuiltIn failed", t) }
            )
        }
        if (prefs.getInt("installedFor", -1) != appVer) {
            // new APK -> make sure the bundled extension is replaced (fresh permission grant too)
            wec.list().accept(
                { list ->
                    val old = list?.firstOrNull { it.id == EXT_ID }
                    prefs.edit().putInt("installedFor", appVer).apply()
                    if (old != null) {
                        wec.uninstall(old).accept({ install() }, { install() })
                    } else install()
                },
                { install() }
            )
        } else install()
    }

    private fun onExtensionReady(ext: WebExtension) {
        Log.i(TAG, "Extension ready: ${ext.id}")
        extension = ext
        ext.setActionDelegate(actionDelegate)
        ext.setTabDelegate(tabDelegate)
        ext.setMessageDelegate(bridge, "browser")
        session?.let {
            it.webExtensionController.setTabDelegate(ext, object : WebExtension.SessionTabDelegate {})
            runtime.webExtensionController.setTabActive(it, true)
        }
    }

    private val actionDelegate = object : WebExtension.ActionDelegate {
        override fun onBrowserAction(extension: WebExtension, session: GeckoSession?, action: WebExtension.Action) {
            browserAction = action
            ui.post { updateIcon(action) }
        }

        override fun onOpenPopup(extension: WebExtension, action: WebExtension.Action): GeckoResult<GeckoSession>? =
            openPopup()

        override fun onTogglePopup(extension: WebExtension, action: WebExtension.Action): GeckoResult<GeckoSession>? =
            if (popupScrim.visibility == View.VISIBLE) { closePopup(); null } else openPopup()
    }

    private val tabDelegate = object : WebExtension.TabDelegate {
        override fun onNewTab(source: WebExtension, createDetails: WebExtension.CreateTabDetails): GeckoResult<GeckoSession>? {
            closePopup()
            val s = GeckoSession()
            wire(s)
            whenOpen(s) {
                session?.let { retired.add(it) }
                session = s
                geckoView.setSession(s)
                runtime.webExtensionController.setTabActive(s, true)
            }
            return GeckoResult.fromValue(s)   // GeckoView opens + loads it
        }
    }

    private fun updateIcon(a: WebExtension.Action) {
        btnExt.contentDescription = a.title ?: "Snagly"
        btnExt.alpha = if (a.enabled == false) 0.4f else 1f
        a.icon?.getBitmap(96)?.accept(
            { bmp: Bitmap? -> if (bmp != null) btnExt.setImageBitmap(bmp) },
            { t -> Log.w(TAG, "icon failed", t) }
        )
    }

    // ---------------------------------------------------------------- popup

    private fun openPopup(): GeckoResult<GeckoSession> {
        closePopup()
        val s = GeckoSession()
        popupSession = s
        popupScrim.visibility = View.VISIBLE
        whenOpen(s) { popupView.setSession(s) }
        return GeckoResult.fromValue(s)
    }

    private fun closePopup() {
        if (popupScrim.visibility != View.VISIBLE && popupSession == null) return
        popupScrim.visibility = View.GONE
        runCatching { popupView.releaseSession() }
        popupSession?.let { runCatching { it.close() } }
        popupSession = null
    }

    // ---------------------------------------------------------------- browsing

    private fun wire(s: GeckoSession) {
        s.navigationDelegate = nav
        s.progressDelegate = prog
        s.contentDelegate = content
        extension?.let { s.webExtensionController.setTabDelegate(it, object : WebExtension.SessionTabDelegate {}) }
    }

    private fun whenOpen(s: GeckoSession, tries: Int = 0, block: () -> Unit) {
        if (s.isOpen) block()
        else if (tries < 200) ui.postDelayed({ whenOpen(s, tries + 1, block) }, 50)
    }

    private fun goBack() {
        if (popupScrim.visibility == View.VISIBLE) closePopup()
        else if (canGoBack) session?.goBack()
    }

    private fun load(input: String) {
        val t = input.trim()
        if (t.isEmpty()) return
        val url = when {
            Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:.*").matches(t) -> t
            t.contains('.') && !t.contains(' ') -> "https://$t"
            else -> "https://www.google.com/search?q=" + Uri.encode(t)
        }
        session?.loadUri(url)
        geckoView.requestFocus()
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
            .hideSoftInputFromWindow(urlBar.windowToken, 0)
    }

    private val nav = object : GeckoSession.NavigationDelegate {
        override fun onLocationChange(
            session: GeckoSession,
            url: String?,
            perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
            hasUserGesture: Boolean
        ) {
            if (session === this@MainActivity.session && !urlBar.hasFocus()) urlBar.setText(url ?: "")
        }

        override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
            if (session === this@MainActivity.session) this@MainActivity.canGoBack = canGoBack
        }

        override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
            session.loadUri(uri)   // keep it simple: open links/popups in the same tab
            return null
        }
    }

    private val prog = object : GeckoSession.ProgressDelegate {
        override fun onPageStart(session: GeckoSession, url: String) {
            progress.visibility = View.VISIBLE
        }

        override fun onProgressChange(session: GeckoSession, p: Int) {
            progress.progress = p
            progress.visibility = if (p in 1..99) View.VISIBLE else View.INVISIBLE
        }

        override fun onPageStop(session: GeckoSession, success: Boolean) {
            progress.visibility = View.INVISIBLE
        }
    }

    private val content = object : GeckoSession.ContentDelegate {
        override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) {
            val c = WindowInsetsControllerCompat(window, window.decorView)
            if (fullScreen) {
                toolbar.visibility = View.GONE
                c.hide(WindowInsetsCompat.Type.systemBars())
                c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            } else {
                toolbar.visibility = View.VISIBLE
                c.show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }
}
