package dev.taskdesk.mobile

import android.text.InputType
import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.autofill.Fields
import dev.taskdesk.mobile.secure.Crypto
import dev.taskdesk.mobile.secure.SealPurpose
import dev.taskdesk.mobile.vault.PwCard
import dev.taskdesk.mobile.vault.PwItem
import dev.taskdesk.mobile.vault.PwPage
import dev.taskdesk.mobile.vault.Passwords
import dev.taskdesk.mobile.vault.PwKeys
import dev.taskdesk.mobile.vault.PwLevel
import dev.taskdesk.mobile.vault.PwMatch
import dev.taskdesk.mobile.vault.Totp
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import javax.crypto.KeyAgreement

/** Taskdesk's own vaults on the phone (vault/Passwords.kt) against a vault the real server/pwstore.ts made. */
class PasswordsTest {
    /** server/pwstore.cases.json (scripts/pwstore-cases.ts): the phone listener's answers and the plain values. */
    private val cases by lazy { json.parseToJsonElement(File("../../server/pwstore.cases.json").readText()).jsonObject }
    private val params: ECParameterSpec = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
    private fun agreeWith(d: String): (ECPublicKey) -> ByteArray = { epk ->
        val key = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(d, 16), params))
        KeyAgreement.getInstance("ECDH").apply { init(key); doPhase(epk, true) }.generateSecret()
    }

    @Test
    fun opensWhatTheServerSealed() {
        val raw = json.decodeFromJsonElement(PwPage.serializer(), cases["page"]!!)
        val person = raw.person
        val phoneCode = Crypto.keyCode(cases["publicKey"]!!.jsonPrimitive.content)
        val (list, all) = Passwords.parse(raw, phoneCode)
        val v = list.vaults.single()
        val page = all.getValue(v.slug)
        assertEquals("approval", v.level)
        // The archived item stays off the phone; the counts are the live ones.
        assertEquals(2, page.items.size)
        assertEquals(1, v.archived)
        assertEquals(1, v.logins)
        assertEquals(1, v.cards)
        assertTrue(page.items.first { it.kind == "login" }.has.containsAll(listOf("password", "username")))
        // Another phone's copy is not offered as this phone's.
        assertEquals(null, Passwords.parse(raw, "someone-else").first.vaults.single().keep)
        // The phone's keep copy, opened with the phone's key, is the vault's key.
        val token = String(Crypto.open(v.keep!!, cases["publicKey"]!!.jsonPrimitive.content, SealPurpose.KEEP, person, v.slug, agreeWith(cases["d"]!!.jsonPrimitive.content)))
        val key = PwKeys.parse(token)
        assertEquals(person, key.person)
        assertEquals(v.slug, key.vault)
        val plain = cases["plain"]!!.jsonObject
        for (item in page.items) {
            val want = plain[item.id]!!.jsonObject
            val s = PwKeys.secrets(key, v.publicKey, item)
            want["username"]?.let { assertEquals(it.jsonPrimitive.content, s.username) }
            want["password"]?.let { assertEquals(it.jsonPrimitive.content, s.password) }
            want["otp"]?.let { assertEquals(it.jsonPrimitive.content, s.otp) }
            want["notes"]?.let { assertEquals(it.jsonPrimitive.content, s.notes) }
            want["card"]?.let { assertEquals(json.decodeFromString(PwCard.serializer(), it.jsonPrimitive.content), s.card) }
        }
        // A field opens only as itself: the password box read as the username fails its tag.
        val login = page.items.first { it.kind == "login" }
        assertTrue(runCatching { PwKeys.openField(key, v.publicKey, login.id, "username", login.fields["password"]!!) }.isFailure)
        // ... and only for its own item.
        val card = page.items.first { it.kind == "card" }
        assertTrue(runCatching { PwKeys.openField(key, v.publicKey, card.id, "password", login.fields["password"]!!) }.isFailure)
        // The release purpose never opens the keep copy.
        assertTrue(runCatching { Crypto.open(v.keep!!, cases["publicKey"]!!.jsonPrimitive.content, SealPurpose.RELEASE, person, v.slug, agreeWith(cases["d"]!!.jsonPrimitive.content)) }.isFailure)
    }

    @Test
    fun keyOfAnOldTokenIsPadded() {
        val k = ByteArray(31) { (it + 1).toByte() }
        val t = "tdv_" + Base64.getUrlEncoder().withoutPadding().encodeToString("""{"p":"td-alice","v":"privat","k":"${Base64.getUrlEncoder().withoutPadding().encodeToString(k)}"}""".toByteArray())
        val key = PwKeys.parse(t)
        assertEquals("privat", key.vault)
        assertTrue(runCatching { PwKeys.parse("tdv_x") }.isFailure)
        assertTrue(runCatching { PwKeys.parse("ops_abc") }.isFailure)
    }

    @Test
    fun levels() {
        assertTrue(PwLevel.rank("free") < PwLevel.rank("approval"))
        assertTrue(PwLevel.rank("approval") < PwLevel.rank("never"))
    }

    @Test
    fun totpMatchesRfc6238() {
        // RFC 6238 appendix B, SHA-1, the 8-digit values cut to 6 by the modulus.
        val secret = base32("12345678901234567890".toByteArray())
        assertEquals("287082", Totp.code(secret, 59_000))
        assertEquals("081804", Totp.code(secret, 1_111_111_109_000))
        assertEquals("94287082", Totp.code("otpauth://totp/x?secret=$secret&digits=8", 59_000))
        assertEquals(1, Totp.secondsLeft(secret, 59_000))
    }

    private fun login(vararg urls: String, hosts: List<String> = emptyList()) = PwItem("a".repeat(26), title = "x", urls = urls.toList(), hosts = hosts)

    @Test
    fun matchesPagesOnlyInBrowsersAndAppsOnlyByTheirPackage() {
        assertEquals("example.co.uk", PwMatch.registrable("login.example.co.uk"))
        assertEquals("example.com", PwMatch.registrable("a.b.example.com"))
        assertEquals(3, PwMatch.hostScore("www.github.com", "github.com"))
        assertEquals(2, PwMatch.hostScore("gist.github.com", "github.com"))
        assertEquals(1, PwMatch.hostScore("login.example.com", "shop.example.com"))
        assertEquals(0, PwMatch.hostScore("github.com.evil.io", "github.com"))
        assertEquals(0, PwMatch.hostScore("evilgithub.com", "github.com"))
        assertEquals(0, PwMatch.hostScore("a.co.uk", "b.co.uk"))
        val gh = login("https://github.com/login", hosts = listOf("github.com"))
        assertEquals(3, PwMatch.score(gh, "com.android.chrome", "github.com"))
        // Any other app may name any domain in its views: not trusted.
        assertEquals(0, PwMatch.score(gh, "com.evil.app", "github.com"))
        assertEquals(null, PwMatch.trustedDomain("com.evil.app", "github.com"))
        // An app fits only a login that names its package.
        val app = login("androidapp://com.github.android", hosts = listOf("com.github.android"))
        assertEquals(3, PwMatch.score(app, "com.github.android", null))
        assertEquals(0, PwMatch.score(app, "com.github.android.evil", null))
        assertEquals(0, PwMatch.score(gh, "com.github.android", null))
        // Cards and notes never fill a login form.
        assertEquals(0, PwMatch.score(gh.copy(kind = "card"), "com.android.chrome", "github.com"))
    }

    @Test
    fun fieldKinds() {
        val text = InputType.TYPE_CLASS_TEXT
        assertEquals(Fields.Kind.PASSWORD, Fields.kindOf(listOf("password"), emptyMap(), text, ""))
        assertEquals(Fields.Kind.USERNAME, Fields.kindOf(listOf("emailAddress"), emptyMap(), text, ""))
        assertEquals(Fields.Kind.PASSWORD, Fields.kindOf(emptyList(), mapOf("type" to "password"), text, ""))
        assertEquals(Fields.Kind.OTP, Fields.kindOf(emptyList(), mapOf("type" to "text", "autocomplete" to "one-time-code"), text, ""))
        assertEquals(Fields.Kind.USERNAME, Fields.kindOf(emptyList(), mapOf("type" to "email"), text, ""))
        assertEquals(Fields.Kind.PASSWORD, Fields.kindOf(emptyList(), emptyMap(), text or InputType.TYPE_TEXT_VARIATION_PASSWORD, ""))
        assertEquals(Fields.Kind.USERNAME, Fields.kindOf(emptyList(), emptyMap(), text, "login_email"))
        assertEquals(Fields.Kind.NONE, Fields.kindOf(emptyList(), emptyMap(), text, "search_box"))
        assertEquals(Fields.Kind.NONE, Fields.kindOf(emptyList(), mapOf("type" to "checkbox"), text, "remember login"))
        assertNotNull(Fields.kindOf(emptyList(), emptyMap(), 0, ""))
        // A lone email field (a contact form) offers nothing; a declared username field (a sign-in's first step) does.
        assertTrue(Fields.declaresUser(emptyList(), mapOf("autocomplete" to "username")))
        assertTrue(Fields.declaresUser(listOf("username"), emptyMap()))
        assertFalse(Fields.declaresUser(emptyList(), mapOf("type" to "email", "autocomplete" to "email")))
        assertFalse(Fields.worthOffering(user = true, password = false, otp = false, strongUser = false))
        assertTrue(Fields.worthOffering(user = true, password = false, otp = false, strongUser = true))
        assertTrue(Fields.worthOffering(user = false, password = true, otp = false, strongUser = false))
    }

    /** RFC 4648 base32 (the RFC 6238 test key is the ASCII digits, made here instead of a fixed string). */
    private fun base32(b: ByteArray): String {
        val abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val out = StringBuilder()
        var buf = 0
        var bits = 0
        for (x in b) {
            buf = (buf shl 8) or (x.toInt() and 0xff)
            bits += 8
            while (bits >= 5) { out.append(abc[(buf shr (bits - 5)) and 31]); bits -= 5 }
        }
        if (bits > 0) out.append(abc[(buf shl (5 - bits)) and 31])
        return out.toString()
    }
}
