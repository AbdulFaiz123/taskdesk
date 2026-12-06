package dev.taskdesk.mobile

import dev.taskdesk.mobile.vault.OAuth
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A read approval sends a token only when the provider's answer holds nothing but read scopes. */
class OAuthScopeTest {
    @Test
    fun readOnly() {
        assertTrue(OAuth.onlyReads("google", "https://www.googleapis.com/auth/gmail.readonly openid https://www.googleapis.com/auth/userinfo.email"))
        assertFalse(OAuth.onlyReads("google", "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send"))
        assertFalse(OAuth.onlyReads("google", null))
        assertFalse(OAuth.onlyReads("google", ""))
        // Microsoft answers with or without the Graph prefix.
        assertTrue(OAuth.onlyReads("microsoft", "Mail.Read User.Read openid profile email"))
        assertTrue(OAuth.onlyReads("microsoft", "https://graph.microsoft.com/Files.Read"))
        assertFalse(OAuth.onlyReads("microsoft", "Mail.Read Mail.Send"))
    }
}
