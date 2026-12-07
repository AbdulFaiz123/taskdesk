package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.secure.Crypto
import dev.taskdesk.mobile.secure.SealPurpose
import dev.taskdesk.mobile.secure.Sealed
import dev.taskdesk.mobile.vault.PwItem
import dev.taskdesk.mobile.vault.PwKeys
import dev.taskdesk.mobile.vault.PwPasskey
import dev.taskdesk.mobile.vault.PwPasskeySave
import dev.taskdesk.mobile.vault.PwVault
import dev.taskdesk.mobile.vault.WebAuthn
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.interfaces.ECPublicKey
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import javax.crypto.KeyAgreement

/**
 * Passkeys (vault/Passkeys.kt) against server/passkey.cases.json (made by server/webauthn.test.ts, the reference): the
 * sealed passkey opens, the authenticator data and attestation object match byte for byte, the reference's signature
 * verifies with this key and one made here does too; and the rules for who may ask.
 */
class PasskeysTest {
    private val c by lazy { json.parseToJsonElement(File("../../server/passkey.cases.json").readText()).jsonObject }
    private fun s(k: String) = c[k]!!.jsonPrimitive.content
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    private fun unhex(h: String) = h.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    private fun vaultKey(): Pair<PwVault, PwKeys.VaultKey> {
        val d = BigInteger(1, Base64.getDecoder().decode(s("phonePrivate")))
        val agree: (ECPublicKey) -> ByteArray = { epk ->
            val k = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(d, Crypto.p256))
            KeyAgreement.getInstance("ECDH").apply { init(k); doPhase(epk, true) }.generateSecret()
        }
        val keep = json.decodeFromJsonElement(Sealed.serializer(), c["keep"]!!)
        val token = String(Crypto.open(keep, s("phonePublic"), SealPurpose.KEEP, s("person"), s("vault"), agree))
        return PwVault(slug = s("vault"), name = "Passkeys", level = "approval", publicKey = s("publicKey"), keep = keep) to PwKeys.parse(token)
    }

    @Test
    fun matchesTheReference() {
        val (v, key) = vaultKey()
        val item = json.decodeFromJsonElement(PwItem.serializer(), c["item"]!!)
        assertEquals("passkey", item.kind)
        val p = PwPasskeySave.open(key, v.publicKey, item)
        val expected = json.decodeFromJsonElement(PwPasskey.serializer(), c["passkey"]!!)
        assertEquals(expected.copy(key = WebAuthn.b64u(Crypto.sha256(expected.key.toByteArray()))), p)
        assertEquals(listOf(p.rpId), item.hosts)

        val pub = WebAuthn.publicKey(WebAuthn.unb64u(s("x")), WebAuthn.unb64u(s("y")))
        assertEquals(s("cose"), hex(WebAuthn.coseKey(pub)))
        val reg = c["registration"]!!.jsonObject
        val (ad, att) = WebAuthn.register(p, pub)
        assertEquals(reg["authenticatorData"]!!.jsonPrimitive.content, hex(ad))
        assertEquals(reg["attestationObject"]!!.jsonPrimitive.content, hex(att))
        assertEquals(s("clientDataHash"), hex(Crypto.sha256(s("clientDataJSON").toByteArray())))

        // The reference's signature verifies with the public key; so does one made here, over the same bytes.
        val a = c["assertion"]!!.jsonObject
        val cdh = unhex(s("clientDataHash"))
        val refAd = unhex(a["authenticatorData"]!!.jsonPrimitive.content)
        assertTrue(WebAuthn.verify(pub, refAd + cdh, unhex(a["signature"]!!.jsonPrimitive.content)))
        val (ad2, sig) = WebAuthn.assert(p, "Example.com", cdh, listOf(p.credentialId))
        assertArrayEquals(refAd, ad2)
        assertTrue(WebAuthn.verify(pub, ad2 + cdh, sig))
        // Never for another site, nor when the site asks for another passkey.
        assertFalse(runCatching { WebAuthn.assert(p, "evil.example", cdh) }.isSuccess)
        assertFalse(runCatching { WebAuthn.assert(p, p.rpId, cdh, listOf("AQID")) }.isSuccess)
        // The answer Credential Manager passes back names the same credential and user.
        val out = json.parseToJsonElement(WebAuthn.assertionJson(p, s("clientDataJSON").toByteArray(), ad2, sig)).jsonObject
        assertEquals(p.credentialId, out["rawId"]!!.jsonPrimitive.content)
        assertEquals(p.userHandle, out["response"]!!.jsonObject["userHandle"]!!.jsonPrimitive.content)
    }

    @Test
    fun makesAndSealsANewPasskey() {
        val (v, key) = vaultKey()
        val (p, pub) = WebAuthn.make("Login.Example.org", "casey", "handle".toByteArray(), "Casey")
        assertEquals("login.example.org", p.rpId)
        assertEquals(16, p.credentialIdBytes.size)
        val body = PwPasskeySave.body(s("person"), v, p)
        assertEquals("passkey", body["kind"])
        assertEquals(listOf("https://login.example.org"), body["urls"])
        assertFalse(body.toString().contains(p.key))
        @Suppress("UNCHECKED_CAST")
        val m = (body["fields"] as Map<String, Map<String, Any?>>).getValue("passkey")
        val sealed = Sealed(v = m["v"] as Int, epk = m["epk"] as String, box = m["box"] as String, kid = m["kid"] as String)
        val item = PwItem(id = body["id"] as String, kind = "passkey", fields = mapOf("passkey" to sealed))
        assertEquals(p, PwPasskeySave.open(key, v.publicKey, item))
        // The JSON the iPhone and the server read: v and alg are written.
        val j = WebAuthn.passkeyJson.encodeToString(PwPasskey.serializer(), p)
        assertTrue(j.contains("\"v\":1") && j.contains("\"alg\":-7"))
        // A registration a site reads back as the same key and id.
        val (ad, att) = WebAuthn.register(p, pub)
        assertEquals(0x5D, ad[32].toInt() and 0xff)
        assertEquals(37 + 16 + 2 + 16 + 77, ad.size)
        assertTrue(hex(att).startsWith("a363666d74646e6f6e65"))
        val cdh = Crypto.sha256("x".toByteArray())
        val (ad2, sig) = WebAuthn.assert(p, p.rpId, cdh)
        assertTrue(WebAuthn.verify(pub, ad2 + cdh, sig))
    }

    @Test
    fun readsRequestsAndChecksWhoAsks() {
        val get = WebAuthn.parseRequest("""{"challenge":"Y2g","rpId":"Example.com","allowCredentials":[{"id":"AQID","type":"public-key"}],"userVerification":"required"}""")
        assertEquals("example.com", get.rpId)
        assertEquals(listOf("AQID"), get.allowed)
        val create = WebAuthn.parseRequest("""{"challenge":"Y2g","rp":{"id":"example.com","name":"Ex"},"user":{"id":"dXNlcg","name":"casey","displayName":"Casey"},"pubKeyCredParams":[{"type":"public-key","alg":-8},{"type":"public-key","alg":-7}]}""")
        assertEquals("casey", create.userName)
        assertEquals(listOf(-8, -7), create.algs)
        // A get without rpId takes the page's host.
        assertEquals("example.com", WebAuthn.parseRequest("""{"challenge":"Y2g"}""", "example.com").rpId)

        assertTrue(WebAuthn.originFits("https://login.example.com", "example.com"))
        assertTrue(WebAuthn.originFits("https://example.com/", "example.com"))
        assertFalse(WebAuthn.originFits("http://example.com", "example.com"))
        assertFalse(WebAuthn.originFits("https://example.com.evil.net", "example.com"))
        assertFalse(WebAuthn.originFits("https://evil.co.uk", "co.uk"))

        val cert = "cert".toByteArray()
        val fp = WebAuthn.fingerprint(cert)
        val links = """[{"relation":["delegate_permission/common.handle_all_urls","delegate_permission/common.get_login_creds"],"target":{"namespace":"android_app","package_name":"com.example.app","sha256_cert_fingerprints":["$fp"]}}]"""
        assertTrue(WebAuthn.assetLinksAllow(links, "com.example.app", fp))
        assertFalse(WebAuthn.assetLinksAllow(links, "com.evil.app", fp))
        assertFalse(WebAuthn.assetLinksAllow(links, "com.example.app", WebAuthn.fingerprint("other".toByteArray())))
        assertFalse(WebAuthn.assetLinksAllow(links.replace("get_login_creds", "x"), "com.example.app", fp))
        assertFalse(WebAuthn.assetLinksAllow("not json", "com.example.app", fp))
        assertTrue(WebAuthn.appOrigin(cert).startsWith("android:apk-key-hash:"))
    }
}
