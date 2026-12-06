package dev.taskdesk.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.net.URI
import java.net.URLDecoder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Host, port and token of the phone listener (server/mobile.ts), like `Pairing` in ios/Taskdesk/API.swift. Host and
 * port live in the app's preferences; the token only in a file encrypted with an Android Keystore key that never
 * leaves the phone (no backup: data_extraction_rules.xml).
 */
data class Pairing(val host: String, val port: Int, val token: String) {
    /** The demo ("Try the demo"): `Api` answers from `Demo`, nothing leaves the phone. */
    val isDemo: Boolean get() = host == Demo.HOST
    val baseUrl: String get() = "http://${if (host.contains(':')) "[$host]" else host}:$port"

    companion object {
        const val DEFAULT_PORT = 5272
        val demo = Pairing(Demo.HOST, DEFAULT_PORT, "demo")

        /** taskdesk://pair?host=100.x.y.z&port=5272&token=… (⇧I in the web UI). Only tailnet hosts. */
        fun parse(link: String): Pairing? {
            val u = runCatching { URI(link.trim()) }.getOrNull() ?: return null
            if (u.scheme != "taskdesk" || u.host != "pair") return null
            val q = (u.rawQuery ?: return null).split('&').mapNotNull {
                val i = it.indexOf('=')
                if (i <= 0) null else it.substring(0, i) to URLDecoder.decode(it.substring(i + 1), "UTF-8")
            }.toMap()
            val host = q["host"] ?: return null
            val token = q["token"] ?: return null
            if (!isTailnet(host) || token.length < 32) return null
            return Pairing(host, q["port"]?.toIntOrNull() ?: DEFAULT_PORT, token)
        }

        /** Only Tailscale addresses (100.64.0.0/10) or MagicDNS names: a link cannot point the app at another server. */
        fun isTailnet(host: String): Boolean {
            if (host.endsWith(".ts.net") && host.length > ".ts.net".length) return true
            val p = host.split('.')
            if (p.size != 4) return false
            val n = p.map { it.toIntOrNull() ?: return false }
            return n.all { it in 0..255 } && n[0] == 100 && n[1] in 64..127
        }

        fun load(ctx: Context): Pairing? {
            val prefs = ctx.getSharedPreferences("pairing", Context.MODE_PRIVATE)
            val host = prefs.getString("host", null)?.takeIf { it.isNotEmpty() } ?: return null
            val token = TokenStore.read(ctx) ?: return null
            return Pairing(host, prefs.getInt("port", DEFAULT_PORT), token)
        }

        fun clear(ctx: Context) {
            ctx.getSharedPreferences("pairing", Context.MODE_PRIVATE).edit().clear().apply()
            TokenStore.clear(ctx)
        }
    }

    fun save(ctx: Context) {
        TokenStore.write(ctx, token)
        ctx.getSharedPreferences("pairing", Context.MODE_PRIVATE).edit().putString("host", host).putInt("port", port).apply()
    }
}

/** The pairing token, AES-GCM with a Keystore key (StrongBox when the phone has one). */
object TokenStore {
    private const val ALIAS = "taskdesk-token"
    private fun file(ctx: Context) = File(ctx.noBackupFilesDir, "token.bin")

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        fun make(strongBox: Boolean): SecretKey {
            val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setIsStrongBoxBacked(strongBox)
                .build()
            gen.init(spec)
            return gen.generateKey()
        }
        return runCatching { make(true) }.getOrElse { make(false) }
    }

    fun write(ctx: Context, token: String) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(token.toByteArray())
        file(ctx).writeText(Base64.encodeToString(out, Base64.NO_WRAP))
    }

    fun read(ctx: Context): String? = runCatching {
        val f = file(ctx)
        if (!f.exists()) return null
        val raw = Base64.decode(f.readText(), Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw.copyOfRange(0, 12)))
        String(c.doFinal(raw.copyOfRange(12, raw.size)))
    }.getOrNull()

    fun clear(ctx: Context) {
        file(ctx).delete()
        runCatching { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(ALIAS) }
    }
}
