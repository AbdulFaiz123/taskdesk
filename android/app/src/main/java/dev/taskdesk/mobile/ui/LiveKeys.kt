package dev.taskdesk.mobile.ui

import android.content.Context
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import dev.taskdesk.mobile.Live

/**
 * A hidden view that takes the keyboard for the live view (the iPhone's KeyInputView): letters, swiped words and
 * dictation go into the page as text, Enter as Enter, delete as Backspace. A keyboard that composes (autocorrect,
 * suggestions) is followed by its difference (`Live.diff`), so the page's field ends up with what the keyboard shows.
 * A hardware keyboard's arrows, Tab and Esc work too. Nothing typed is kept here.
 */
class KeyInputView(context: Context) : View(context) {
    var onText: (String) -> Unit = {}
    var onKey: (String) -> Unit = {}
    /** The focused field's kind ("email", "url", "number", …): the keyboard that fits it. */
    var kind: String = "text"
        set(v) {
            if (v == field) return
            field = v
            if (hasFocus()) imm.restartInput(this)
        }

    private val imm get() = context.getSystemService(InputMethodManager::class.java)

    init {
        isFocusable = true
        isFocusableInTouchMode = true
    }

    fun show() {
        requestFocus()
        imm.showSoftInput(this, InputMethodManager.SHOW_IMPLICIT)
    }

    fun hide() {
        imm.hideSoftInputFromWindow(windowToken, 0)
        clearFocus()
    }

    override fun onCheckIsTextEditor() = true

    override fun onCreateInputConnection(out: EditorInfo): InputConnection {
        out.inputType = Live.inputType(kind)
        out.imeOptions = EditorInfo.IME_ACTION_NONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_FULLSCREEN or
            EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
        out.initialSelStart = 0
        out.initialSelEnd = 0
        return Connection()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        val name = KEYS[keyCode]
        if (name != null) { onKey(name); return true }
        val c = event.unicodeChar
        if (c != 0 && !event.isCtrlPressed) { onText(String(Character.toChars(c))); return true }
        return super.onKeyDown(keyCode, event)
    }

    private inner class Connection : BaseInputConnection(this, false) {
        private var composing = ""

        private fun replace(now: String) {
            val (back, add) = Live.diff(composing, now)
            repeat(back) { onKey("Backspace") }
            if (add.isNotEmpty()) {
                // Enter inside a commit is a key of its own (a form sends on it).
                add.split('\n').forEachIndexed { i, part -> if (i > 0) onKey("Enter"); if (part.isNotEmpty()) onText(part) }
            }
        }

        override fun setComposingText(text: CharSequence, newCursorPosition: Int): Boolean {
            replace(text.toString()); composing = text.toString(); return true
        }

        override fun commitText(text: CharSequence, newCursorPosition: Int): Boolean {
            replace(text.toString()); composing = ""; return true
        }

        override fun finishComposingText(): Boolean { composing = ""; return true }

        override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
            if (composing.isNotEmpty()) {
                val keep = composing.dropLast(beforeLength.coerceAtMost(composing.length))
                replace(keep); composing = keep
            } else repeat(beforeLength) { onKey("Backspace") }
            repeat(afterLength) { onKey("Delete") }
            return true
        }

        override fun sendKeyEvent(event: KeyEvent): Boolean {
            if (event.action == KeyEvent.ACTION_DOWN) {
                composing = ""
                val name = KEYS[event.keyCode]
                if (name != null) onKey(name)
                else if (event.unicodeChar != 0) onText(String(Character.toChars(event.unicodeChar)))
            }
            return true
        }

        override fun performEditorAction(actionCode: Int): Boolean { onKey("Enter"); return true }

        // The page holds the text, not this view: nothing around the cursor to read back.
        override fun getTextBeforeCursor(n: Int, flags: Int): CharSequence = ""
        override fun getTextAfterCursor(n: Int, flags: Int): CharSequence = ""
    }

    companion object {
        val KEYS = mapOf(
            KeyEvent.KEYCODE_DEL to "Backspace", KeyEvent.KEYCODE_FORWARD_DEL to "Delete", KeyEvent.KEYCODE_ENTER to "Enter",
            KeyEvent.KEYCODE_NUMPAD_ENTER to "Enter", KeyEvent.KEYCODE_TAB to "Tab", KeyEvent.KEYCODE_ESCAPE to "Escape",
            KeyEvent.KEYCODE_DPAD_LEFT to "ArrowLeft", KeyEvent.KEYCODE_DPAD_RIGHT to "ArrowRight", KeyEvent.KEYCODE_DPAD_UP to "ArrowUp",
            KeyEvent.KEYCODE_DPAD_DOWN to "ArrowDown", KeyEvent.KEYCODE_PAGE_UP to "PageUp", KeyEvent.KEYCODE_PAGE_DOWN to "PageDown",
            KeyEvent.KEYCODE_MOVE_HOME to "Home", KeyEvent.KEYCODE_MOVE_END to "End",
        )
    }
}
