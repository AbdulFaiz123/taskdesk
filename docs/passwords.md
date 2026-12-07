# Taskdesk's own password manager

Taskdesk keeps website logins, payment cards and notes in vaults of its own, on the person's Taskdesk server. This is
the default way. 1Password, Bitwarden and KeePassXC stay as connected password managers (docs/logins.md): their
logins stay in that app and Taskdesk reads them from there. A connected vault can be copied in once or kept in sync,
and every common password manager's export file can be imported, so nobody depends on outside software.

Code: `server/pwstore.ts` (vaults, sealing, levels, the manager for the website logins, agent changes),
`server/pwimport.ts` (the importers), `server/routes/passwords.ts` (API), `web/PasswordVaults.tsx` (Settings ›
Passwords). Tests: `server/pwstore.test.ts`, `server/pwimport.test.ts`.

## Levels

Every vault has a P-256 key pair. Each secret field of an item (username, password, one-time-code secret, notes, a
card) is sealed on its own to the vault's public key with the same ECIES as `server/sealed.ts`. The AAD is
`taskdesk-pw/v1\n<person>\n<vault>\n<item>\n<field>`, so a field cannot be passed off as another one. Writing (an
import, a new item, a change of one field) needs only the public key. Reading needs the private key, which is the
vault's token (`tdv_…`). The level decides where that token is:

| Level | Where the key is | Agents |
| --- | --- | --- |
| Fills at once (`free`) | the service-only store (`tokenstore.ts`), like a free 1Password vault | fill at once |
| Asks you (`approval`) | only sealed to the phone (and the paired Mac) for `release`, like an on-request vault | after Face ID / Touch ID, for that task and site |
| Never for agents (`never`) | only sealed to the phone for `keep` | never; agents can still save new logins into it |

The phone also gets a `keep` copy of every vault's key (`StoredVault.keep`), so the phone app can read all of its
person's vaults itself.

Free and approval vaults are website-login vaults of `sitelogins.ts` with manager `taskdesk` (`pwmanagers.ts`).
Because the token is just a token there, `login_fill`, `login_otp`, `login_list`, `card_fill` and both approvals (Face
ID on the phone, Touch ID on the Mac) work for them unchanged. An approval hands the server the vault's key for the
seconds it reads the approved items, exactly like an on-request 1Password vault.

Moving up (free → approval → never) works on the server: it seals the key to the phone and forgets its own copy.
Moving down needs the key, which only the phone holds (`setLevel` with the token the phone hands over; the phone UI
for it is the next step). A free vault can be shown and edited in the web app; protected vaults show titles and
websites only, and their secret fields can be replaced but not read there.

Stored in the clear: titles, websites, folders, a card's last 4 digits and expiry. The server needs them to match a
site and to list items.

## Items

Logins, cards and notes. A change never loses a value: the old sealed fields go into the item's history (10
versions). A delete goes to the archive (restorable); only the person deletes for good. Data:
`<data>/passwords/<person>/<vault>.json` (0600).

## Agents

- `login_list` names the person's Taskdesk vaults to save new logins in.
- `login_change` on a Taskdesk vault runs at once, without an approval: create (with `generate: true` a strong
  password is made on the server), edit (history kept), delete (to the archive), move (only out of a free vault and
  never into a less protected one). The task shows an activity row for each change.
- Through the `api` tool an agent may add items, import a file and generate a password. It can never read a secret:
  revealing an item is the person's own click in the app only (refused for agents and for requests from the server
  itself in multiplayer).

## Import

`server/pwimport.ts` reads the export files of 1Password (.1pux, CSV), Bitwarden (JSON, CSV; an encrypted JSON is
refused), Chrome/Edge/Brave, Firefox, Apple Passwords/Safari, LastPass, Dashlane, KeePass (XML) and KeePassXC (CSV),
Proton Pass (JSON, zip, CSV), NordPass, Keeper, Enpass, RoboForm, and any CSV with recognisable columns. The format is
detected from the file name and content. Settings › Passwords shows what a file holds before it imports, and says
where each app exports its passwords. Importing the same file again updates items instead of adding copies (the
source's item id, else title + websites + username).

## Copying in a connected vault

A connected vault that fills at once (its token is on the server) can be copied into a Taskdesk vault (Settings ›
Passwords › Copy a connected vault in). With "Keep in sync" it is copied again every 6 hours (a 30-minute timer,
`TASKDESK_PASSWORD_SYNC=off` turns it off). Connected vaults that ask each time have no token on the server: export
them from the app and import the file.

## Password-manager role on the devices (assessment, 07.12.2026)

Whether the phone and desktop apps can register with the system as a password manager, so other apps and browsers
can fill from Taskdesk:

| Platform | System API | Verdict |
| --- | --- | --- |
| iPhone | AutoFill Credential Provider extension (`ASCredentialProviderViewController`, Settings › Passwords › AutoFill) | Doable and fairly simple: an app extension in `ios/project.yml` that shares the app's Keychain group, opens the `keep` copy of a vault key with the Secure Enclave key (Face ID) and reads the sealed items over the phone listener. The next step after this change. |
| Android | `AutofillService` (Android 8+) and Credential Manager's `CredentialProviderService` (Android 14+) | Doable and fairly simple, the same design as the iPhone. After the iPhone. |
| Mac | the same AutoFill Credential Provider extension, inside a native app bundle | Not simple: the desktop app is Electron, so it would need a native app extension embedded, signed and provisioned with it. Left out for now. |
| Windows | no system API for third-party password autofill (Windows 11's plugin API covers passkeys only) | Not possible without a browser extension. Left out. |

The browser extension stays out for now.
