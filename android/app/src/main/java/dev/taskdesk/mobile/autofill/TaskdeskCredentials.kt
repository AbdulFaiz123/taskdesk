package dev.taskdesk.mobile.autofill

import android.os.CancellationSignal
import android.os.OutcomeReceiver
import androidx.annotation.RequiresApi
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.provider.Action
import androidx.credentials.provider.BeginCreateCredentialRequest
import androidx.credentials.provider.BeginCreateCredentialResponse
import androidx.credentials.provider.BeginGetCredentialRequest
import androidx.credentials.provider.BeginGetCredentialResponse
import androidx.credentials.provider.BeginGetPasswordOption
import androidx.credentials.provider.CredentialEntry
import androidx.credentials.provider.CredentialProviderService
import androidx.credentials.provider.PasswordCredentialEntry
import androidx.credentials.provider.ProviderClearCredentialStateRequest
import dev.taskdesk.mobile.vault.Passwords

/**
 * Taskdesk as a Credential Manager provider (Android 14+, docs/passwords.md "On the phone"): an app that asks the
 * system for a saved password gets the Taskdesk logins that name that app (`androidapp://<package>`) and "Pick a
 * login". Like autofill, an entry is locked until the person approves it in FillActivity. Nothing is saved from here.
 */
@RequiresApi(34)
class TaskdeskCredentials : CredentialProviderService() {
    override fun onBeginGetCredentialRequest(request: BeginGetCredentialRequest, cancellationSignal: CancellationSignal, callback: OutcomeReceiver<BeginGetCredentialResponse, GetCredentialException>) {
        Passwords.load(this)
        val options = request.beginGetCredentialOptions.filterIsInstance<BeginGetPasswordOption>()
        if (options.isEmpty() || !Passwords.usable() || Passwords.list.value?.vaults.orEmpty().none { it.keep != null }) return callback.onResult(BeginGetCredentialResponse())
        val pkg = request.callingAppInfo?.packageName
        if (pkg == packageName) return callback.onResult(BeginGetCredentialResponse())
        val target = FillActivity.appLabel(this, pkg)
        val entries = mutableListOf<CredentialEntry>()
        val fits = Passwords.matches(pkg, null, 5)
        options.forEach { o ->
            fits.forEachIndexed { n, m ->
                entries += PasswordCredentialEntry.Builder(this, m.item.user?.takeIf { it.isNotEmpty() } ?: m.item.title, FillActivity.credential(this, pkg, target, m, n), o)
                    .setDisplayName("${m.item.title} · ${m.vault.name}")
                    .build()
            }
        }
        callback.onResult(BeginGetCredentialResponse(entries, listOf(Action("Taskdesk", FillActivity.credential(this, pkg, target, null, 99), "Pick a login"))))
    }

    /** No create entries: logins are added in Settings › Passwords on the computer, or by agents. */
    override fun onBeginCreateCredentialRequest(request: BeginCreateCredentialRequest, cancellationSignal: CancellationSignal, callback: OutcomeReceiver<BeginCreateCredentialResponse, CreateCredentialException>) =
        callback.onResult(BeginCreateCredentialResponse())

    override fun onClearCredentialStateRequest(request: ProviderClearCredentialStateRequest, cancellationSignal: CancellationSignal, callback: OutcomeReceiver<Void?, ClearCredentialException>) =
        callback.onResult(null)
}
