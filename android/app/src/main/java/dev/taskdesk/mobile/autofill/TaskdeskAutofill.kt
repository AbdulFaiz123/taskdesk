package dev.taskdesk.mobile.autofill

import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest
import dev.taskdesk.mobile.vault.Passwords
import dev.taskdesk.mobile.vault.PwMatch

/**
 * Taskdesk as the phone's autofill service (docs/passwords.md, "On the phone"). It answers from the phone's copy of
 * the vaults at once, without the network and without opening anything: the logins that fit the page (a known
 * browser's address) or the app (`androidapp://` in the login), plus "Pick a Taskdesk login". Each suggestion is
 * locked; choosing it opens FillActivity, which asks for the approval and only then opens the vault and fills.
 */
class TaskdeskAutofill : AutofillService() {
    override fun onFillRequest(request: FillRequest, cancellationSignal: CancellationSignal, callback: FillCallback) {
        val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess(null)
        val f = Fields.parse(structure)
        // Never into Taskdesk itself, and nothing without fields or without vaults this phone can open.
        if (!f.fillable || f.pkg == packageName || !Passwords.usable()) return callback.onSuccess(null)
        Passwords.load(this)
        if (Passwords.list.value?.vaults.orEmpty().none { it.keep != null }) return callback.onSuccess(null)
        val domain = PwMatch.trustedDomain(f.pkg, f.webDomain)
        val target = domain ?: FillActivity.appLabel(this, f.pkg)
        val r = FillResponse.Builder()
        Passwords.matches(f.pkg, f.webDomain, 4).forEachIndexed { n, m ->
            @Suppress("DEPRECATION")
            val d = Dataset.Builder(FillActivity.row(this, m.item.title, listOfNotNull(m.item.user?.takeIf { it.isNotEmpty() }, m.vault.name).joinToString(" · ")))
            @Suppress("DEPRECATION") f.all.forEach { d.setValue(it, null) }
            d.setAuthentication(FillActivity.autofill(this, f, target, m, n).intentSender)
            r.addDataset(d.build())
        }
        @Suppress("DEPRECATION")
        val pick = Dataset.Builder(FillActivity.row(this, "Taskdesk", "Pick a login"))
        @Suppress("DEPRECATION") f.all.forEach { pick.setValue(it, null) }
        pick.setAuthentication(FillActivity.autofill(this, f, target, null, 99).intentSender)
        r.addDataset(pick.build())
        callback.onSuccess(r.build())
    }

    /** Saving new logins from other apps is not offered (no SaveInfo): logins are added on the computer or by agents. */
    override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) = callback.onSuccess()
}
