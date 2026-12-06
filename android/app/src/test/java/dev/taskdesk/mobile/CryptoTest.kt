package dev.taskdesk.mobile

import dev.taskdesk.mobile.secure.Crypto
import dev.taskdesk.mobile.secure.Sealed
import dev.taskdesk.mobile.secure.Signed
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import javax.crypto.KeyAgreement

/** The phone's half of server/sealed.ts and server/macguardsig.ts, against values node:crypto made. */
class CryptoTest {
    // Made by node (server/sealed.ts seal, macguardsig.ts pairCode / pairCommit), a throwaway key.
    private val priv = "e7912430b9c5e6d93931bf1c67664e6c15e4cd844eb24d5e6e4ecd320b04af8e"
    private val pub = "BEdGISuFgUAxaak2LSB11brxjon7ppWBQspBISbHg3urNI5vjLvs03CjU2ZEzW4prug4RIrLAm3RhWw+qVwKDnA="
    private val nodeBox = Sealed(1, "BGIipbc3HS4C7VDCzINKNxanXBjqh8O/AJzHkwnE0CdP3SI2o0ULrIIojPKS5C1CiJhcfqcLaGtZO5Gb2oCL1AE=", "9wK1Gl7Y+P/dXJ6yjeN/l1sweiLYlp2IMekJ/MNN4wvzXbvqNpUZ8PSkcLla", "A054-2762-B420-7F12")

    private val params: ECParameterSpec = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
    private fun agreeWith(d: String): (ECPublicKey) -> ByteArray = { epk ->
        val key = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(d, 16), params))
        KeyAgreement.getInstance("ECDH").apply { init(key); doPhase(epk, true) }.generateSecret()
    }

    @Test
    fun codesMatchNode() {
        assertEquals("A054-2762-B420-7F12", Crypto.keyCode(pub))
        assertEquals("EF9A-2771-6108-7091", Crypto.pairCode(pub, "BLOGINS", "AAAAAAAAAAAAAAAAAAAAAA==", "BBBBBBBBBBBBBBBBBBBBBB=="))
        assertEquals("267D-DD65-F721-6213", Crypto.pairCode(pub, null, "n1", "n2"))
        assertEquals("GXWgKgJv8SwtKIUUSZ3bYCcoob8B14gk2C6YaTyjAf0=", Crypto.pairCommit(pub, "AAAAAAAAAAAAAAAAAAAAAA=="))
        assertTrue(Regex("^[A-Za-z0-9+/]{22}==$").matches(Crypto.nonce()))
    }

    @Test
    fun opensWhatNodeSealed() {
        val plain = Crypto.open(nodeBox, pub, Crypto.aad("td-alice", "privat"), agreeWith(priv))
        assertEquals("ops_example-token", String(plain))
    }

    @Test
    fun wrongVaultOrPersonDoesNotOpen() {
        for (aad in listOf(Crypto.aad("td-alice", "work"), Crypto.aad("td-bob", "privat"))) {
            assertTrue(runCatching { Crypto.open(nodeBox, pub, aad, agreeWith(priv)) }.isFailure)
        }
    }

    @Test
    fun sealsAndOpensRoundTrip() {
        val kp = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val recipient = Crypto.b64(Crypto.x963(kp.public as ECPublicKey))
        val s = Crypto.seal("ops_secret", recipient, "", "vault")
        assertEquals(Crypto.keyCode(recipient), s.kid)
        val d = (kp.private as java.security.interfaces.ECPrivateKey).s.toString(16)
        assertEquals("ops_secret", String(Crypto.open(s, recipient, Crypto.aad("", "vault"), agreeWith(d))))
        // The x9.63 form survives a round trip, also for coordinates with leading zero bytes.
        assertArrayEquals(Crypto.unb64(recipient), Crypto.x963(Crypto.publicKey(Crypto.unb64(recipient))))
    }

    @Test
    fun refusesPointsOffTheCurve() {
        val bad = Crypto.unb64(pub).also { it[64] = (it[64] + 1).toByte() }
        assertTrue(runCatching { Crypto.publicKey(bad) }.isFailure)
        assertTrue(runCatching { Crypto.publicKey(ByteArray(33)) }.isFailure)
    }

    @Test
    fun hkdfRfc5869Case1() {
        val ikm = ByteArray(22) { 0x0b }
        val salt = ByteArray(13) { it.toByte() }
        val info = ByteArray(10) { (0xf0 + it).toByte() }
        assertEquals("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865", Crypto.hex(Crypto.hkdf(ikm, salt, info, 42)))
    }

    @Test
    fun signedTextsAsTheMacReadsThem() {
        val g = Json.parseToJsonElement(Signed.grant("g1", "mac-1", "ls", "t1", listOf("shell"), window = 0, now = 1000)).jsonObject
        assertEquals("t1", g["task"]!!.jsonPrimitive.content)
        assertEquals("true", g["once"]!!.jsonPrimitive.content)
        assertEquals(1000 + 600_000L, g["notAfter"]!!.jsonPrimitive.content.toLong())
        val w = Signed.grant("g1", "mac-1", "ls", "t1", listOf("shell"), window = 120, now = 1000)
        assertTrue(w.contains("\"task\":\"*\"") && w.contains("\"scopes\":[\"shell\",\"session\",\"tools\"]") && !w.contains("once"))
        // Sorted keys, like the iPhone's JSONSerialization(.sortedKeys).
        assertEquals("""{"at":5,"kind":"unpair","mac":"m","v":1}""", Signed.unpair("m", keep = false, now = 5))
        assertEquals("""{"at":5,"keep":true,"kind":"unpair","mac":"m","v":1}""", Signed.unpair("m", keep = true, now = 5))
        assertEquals("""{"key":"K/+","kind":"logins-mac-key","v":1}""", Signed.macKey("K/+"))
        assertEquals("""{"id":"g","kind":"revoke","mac":"m","v":1}""", Signed.revoke("g", "m"))
        val shown = Signed.shownBytes("{}")
        assertEquals(0xFF.toByte(), shown[0])
        assertFalse(String(shown.copyOfRange(1, shown.size)).contains('�'))
    }

    @Test
    fun secretHashMatchesTheServer() {
        // server/itemlogins.ts secretHash('password', 'hunter2')
        assertEquals(Crypto.hex(java.security.MessageDigest.getInstance("SHA-256").digest("taskdesk-logins/password/v1\nhunter2".toByteArray())), Crypto.secretHash("password", "hunter2"))
    }
}
