package app.falak.rota

import android.os.SystemClock
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Uses the real app on an emulator: answers loaded, rota made, files built, everything still there after a restart. */
@RunWith(AndroidJUnit4::class)
class AppTest {
    private val files = InstrumentationRegistry.getInstrumentation().targetContext.filesDir

    private fun ActivityScenario<MainActivity>.js(code: String): String {
        val done = CountDownLatch(1)
        var out = ""
        onActivity { a -> a.web.evaluateJavascript(code) { out = it; done.countDown() } }
        assertTrue("page did not answer", done.await(20, TimeUnit.SECONDS))
        return out
    }

    private fun ActivityScenario<MainActivity>.until(what: String, seconds: Int, code: String) {
        val end = SystemClock.elapsedRealtime() + seconds * 1000
        while (js("!!($code)") != "true") {
            assertTrue("timed out: $what", SystemClock.elapsedRealtime() < end)
            SystemClock.sleep(200)
        }
    }

    /** Emulators of old Android versions carry a web engine no updated phone has. There the app must say so, not stay blank. */
    private fun ActivityScenario<MainActivity>.tooOld(): Boolean {
        until("any screen", 60, "document.querySelector('#old, #view h1')")
        return js("!!document.querySelector('#old')") == "true"
    }

    private fun click(q: String) = "document.querySelector('$q').click()"

    @Test
    fun startsEmpty() {
        Store.get(InstrumentationRegistry.getInstrumentation().targetContext).apply { write(""); flush() }
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            if (app.tooOld()) return
            app.until("first question", 40, "document.querySelector('#n')")
            assertEquals("\"\"", app.js("document.querySelector('#n').value"))
        }
    }

    @Test
    fun makesKeepsAndExportsARota() {
        val context = InstrumentationRegistry.getInstrumentation()
        val setup = context.context.assets.open("pharmacy.json").bufferedReader().readText()
        Store.get(context.targetContext).apply { write(setup); flush() }

        ActivityScenario.launch(MainActivity::class.java).use { app ->
            if (app.tooOld()) return
            app.until("month screen", 40, "document.querySelector('[data-a=make]')")
            val t = SystemClock.elapsedRealtime()
            app.js(click("[data-a=make]"))
            app.until("rota", 90, "document.querySelector('#grid')")
            Log.i("RotaTest", "rota made in ${SystemClock.elapsedRealtime() - t} ms")
            assertEquals("\"All must rules are met\"", app.js("document.querySelector('.note h2').textContent"))
            for (kind in listOf("xlsx", "pdf", "png")) {
                app.js(click("[data-a=$kind]"))
                app.until("$kind ready", 60, "document.querySelector('[data-a=host]')")
                app.js(click("#dlg [data-a=shut]"))
            }
        }
        assertTrue("nothing on disk", File(files, "rota.json").length() > 2000)

        ActivityScenario.launch(MainActivity::class.java).use { app ->
            app.until("rota after a restart", 40, "document.querySelector('#grid')")
            assertEquals("true", app.js("!!document.querySelector('[data-a=cell]')"))
        }
    }
}
