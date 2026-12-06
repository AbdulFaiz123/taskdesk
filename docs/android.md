# The Android app: plan

A native Android app (Kotlin + Jetpack Compose) with the features and design of the iPhone app (`ios/`). It talks to
the same phone listener (`server/mobile.ts`: Tailscale only, bearer token, the same allowlist) and gets push through
Firebase Cloud Messaging (FCM) next to APNs in `server/push.ts`. Nothing new on the server's API: whatever the iPhone
may call, Android may call, and nothing more.

The app lives in `android/` (Gradle, its own build; no Node in it). Shared rules stay where they are and are tested on
every platform: `web/view.cases.json` (which list a task is in) runs in `android/app/src/test` too, like
`ios/TaskdeskTests/ViewTests.swift`.

## iPhone app vs. Android: what maps to what

| iPhone (`ios/Taskdesk`) | Android | Notes |
| --- | --- | --- |
| `API.swift` (models, `Pairing`, client) | `api/` (kotlinx.serialization models, OkHttp client) | Same JSON, unknown fields ignored. |
| Keychain token (`Pairing.writeToken`) | Android Keystore AES key + an encrypted file | Token never in plain preferences or backups. |
| `taskdesk://pair?host&port&token` (QR from ⇧I) | Same link: intent filter on `taskdesk://pair`, plus "Paste link" | The camera app opens it; an in-app scanner comes later. Only tailnet hosts (`isTailnet`). |
| `Store.swift` (poll every 4 s, optimistic) | `Store` (ViewModel + StateFlow, poll every 4 s while in front) | Same rules, `Optimistic.swift` → `optimistic.kt`. |
| `TaskListView.swift` (TabView, segments Active · Later · Archive · Flows) | `NavigationBar` Tasks · To-dos · Browser · Settings, segmented buttons | Material 3; two panes on wide screens (`ListDetailPaneScaffold`). |
| `TaskDetailView.swift` (chat), `Markdown.swift` | `ChatScreen`, a small Markdown renderer | Same events as `slimEvents`. |
| `Dock.swift` (question card, done card, "?", remind chips, commands) | `Dock.kt` | docs/cards.md is the spec for both. |
| `Todos.swift` | `TodosScreen` | `/api/todos`. |
| `VoiceNote.swift`, `VoiceOutbox.swift`, `Dictation.swift` | `AudioRecord` 16 kHz mono WAV → `/api/voice`, outbox in a Room table | Same server side (voice.ts). |
| `Push.swift` (APNs, categories, actions, retract) | `FirebaseMessagingService`, notification channels per kind, actions | Data-only messages: the app builds the notification itself. |
| `MediaViewer.swift`, `AttachmentDraft.swift`, `FilePaste.swift` | Coil + a zoomable pager; Photo Picker; share target | `/media`, `/api/upload`. |
| `UsageView.swift`, `BotSheet.swift`, Behavior settings | Same screens | Read only, as on the iPhone. |
| `LiveBrowserView.swift`, `LiveVideo.swift` | WebSocket `/browser/<profile>` with a ticket | Same listener upgrade (`mobileUpgrade`). |
| Protected: `VaultView`, `ApprovalPrompt`, `ApproveActions`, `MacGuard`, `WebLogins`, `OnePassword`, `SMSCodes` | Keystore (StrongBox when there) P-256 keys bound to `BiometricPrompt` | ECDSA P-256 / SHA-256 DER and the ECIES of `sealed.ts` work with Keystore (ECDH from API 31). The 1Password SDK and the Mac guard pairing are the biggest pieces. |
| TestFlight (`.github/workflows/testflight.yml`) | GitHub Actions: build + tests on every PR; signed APK as a release asset, later Play internal testing | |

## Server: FCM next to APNs

- `Device` gets `platform: 'apns' | 'fcm'` (old entries: `apns`). `POST /api/push` takes `platform: 'fcm'` with the FCM
  registration token (its own format check; APNs tokens stay hex).
- FCM HTTP v1: a Google service account (JSON) signs a JWT, which is swapped for an access token (one hour, cached);
  `POST https://fcm.googleapis.com/v1/projects/<id>/messages:send`. The key comes from the environment like the APNs
  key: `TASKDESK_SECRET_FCM_KEY` (the JSON, base64 in one line) or `TASKDESK_FCM_KEY_FILE`.
- Every APNs send (`notifyTask`, `retractTask`, `notifyPerson`, `notifyVault`, `notifyTodo`, `notifyTest`) goes to FCM
  devices as a high-priority data message with the same fields (`taskId`, `askId`, `answer`, `category`, `open`,
  `clear`, `badge`, `kind`). `UNREGISTERED` / `INVALID_ARGUMENT` for the token forgets the device, like a 410 from Apple.
- `pushConfigured()` is true with either key; the setup item "iPhone app" becomes "Phone app".

## Phases

Effort in agent days (one focused task), plus what only Janik can do.

| Phase | What | Effort |
| --- | --- | --- |
| 1. Foundation (done) | Server: FCM in `push.ts` with tests. App: Gradle project, theme from `Theme.swift`, pairing (link + paste, Keystore), API client, task list with the four segments and the view rule (tests against `view.cases.json`), chat (messages, tool rows, markdown) with a plain reply, push registration and notifications that open the task. CI: build and unit tests on every PR, debug APK as an artifact. | 3–4 |
| 2. Cards and actions (done) | Dock: question card (single / multi, option + note, "?" Explain, remind chips, commands via `card-command`, approval link), done card (next steps, to-dos, Archive), folded past cards (`cardAnswers` rules); Later, Archive, Stop, Resume, rename; New task (folder, place; the model picker moved to phase 3); the toast with Undo / Next; notification actions (answer the recommended option, Archive a done card). | 3–4 |
| 3. Daily use (done) | Model picker for New task and a task, to-dos page and editor, voice messages and dictation, attachments (Photo Picker, camera, share target), media viewer, usage, Bots section, Settings › Behavior, offline view-only, chat cache. | 3–4 |
| 4. Protected | Keystore + BiometricPrompt keys; protected connectors (vault grants, Google/Microsoft sign-in), Mac guard pairing and grants, website logins (sealed tokens, 1Password SDK in a WebView), SMS codes (SMS User Consent API instead of the Shortcuts automation), card approvals. Needs a security review like the iOS ones. | 6–8 |
| 5. Live browser and release (release done) | Server browser live view; signed release builds and Play Console internal testing from GitHub Actions (done, "Release (Google Play)" below); docs/android.md as the install guide. | 2–3 |

What only Janik can do: create the Firebase project (FCM key into the server's env file, the app's Firebase values as
CI secrets), a release signing key (CI secret), and a Google Play developer account (25 USD, once) for phase 5. Until
then the app installs as an APK from the GitHub Actions run and works without push.

## Decisions taken in phase 1

- Min SDK 28 (Android 9), target the newest stable SDK. Kotlin, Compose, Material 3, no cross-platform layer.
- Package `dev.taskdesk.mobile` (like the iPhone's default bundle id); forks change `applicationId`.
- Firebase values come from Gradle properties (`taskdesk.fcm.*`), not a checked-in `google-services.json`: a build
  without them runs without push, like an iPhone build without the push entitlement.
- Polling every 4 s like the iPhone; no WebSocket to the phone listener (it has none).
- Every dependency pinned to an exact version that is at least 3 days old (the repo's supply-chain rule), Gradle wrapper
  with its checksum.
- Cleartext HTTP is allowed in the network security config, because a Tailscale IP range cannot be listed there; the
  app itself only ever talks to the paired host, and pairing refuses every host outside 100.64.0.0/10 and `*.ts.net`
  (`Pairing.isTailnet`, tested).
- Notifications open the task.

## Decisions taken in phase 2

- The card rules are a port of `web/dock.ts` (`Dock.kt`: `dockOf`, `openDoneOf`, `cardAnswers`, `doneAnswers`,
  `replyArchive`, `readAnswer`, `combine`), tested in `DockTest` with the cases of `web/dock.test.ts`. Change them together.
- One open card, drawn as the last item of the chat like the web and the iPhone; a tap on an option sends it at once,
  a multi card ticks and sends "Send N". The reply box answers the open card (`askId`); picks never take its text along.
- Reminders: an option's or step's own `at` is resolved by the server (`step` / `askId`+`option`); the ⋮ menu's
  presets (in 1 h, in 3 h, tomorrow 9:00, Monday 9:00, `RemindTimes.kt`, tested) send `until`.
- The toast shows what happened for 6 s with Undo (where the action has one) and Next task (the oldest in Needs you).
- Notification actions: a question's push gets a button for its recommended option (`td-ask-option`, the push's
  `answer` and `askId`), a done card's push gets Archive (`td-done`); `NotificationActions` sends them without opening
  the app.
- Commands with `secret` are not run from the phone ("run it from the web"), as on the iPhone (`card-command` refuses them).

## Decisions taken in phase 3

- Three tabs at the bottom: Tasks, To-dos, Settings. Usage lives in Settings, next to Behavior and this phone (Unpair
  moved there from the list's menu).
- Model: New task has a Model picker (Default, Automatic, every model of `GET /api/models` as "Provider · Model"); a
  task's ⋮ menu has Model…, which posts the `model` action (`provider: "auto"` for Automatic). The phone listener allows
  both (`server/mobile.ts`, tested in `mobileallow.test.ts`).
- To-dos: own to-dos and the open to-dos of done cards in one list by due day (Overdue, Today, Next 7 days, Later, No
  date), group chips to filter, an editor for text, notes, group and due day (`TodoRules.kt`, the rules of
  `web/todos.ts` and `ios/Taskdesk/Todos.swift`, tested). A done card's to-do opens its task.
- Voice: the mic records 16 kHz mono WAV (`Recorder`, `Wav` in `Voice.kt`); the recording bar sends it as a voice
  message (`/api/voice`, then the reply or new task with `voice`) or turns it into text in the box (`/api/dictate`).
  The mic shows only while the person's Voice input is on. RECORD_AUDIO is asked on the first tap.
- Attachments: the system photo picker (no storage permission), the camera through a FileProvider in the cache folder,
  or any file; each is uploaded (`/api/upload`, 50 MB, the listener's limit) and named in the message with the same
  "Attached files" text as the web (`Attachments` in `Media.kt`, tested). The share sheet (text, links, files) opens New
  task with them.
- Media: a card's `media` and file links to images and videos show in the chat, read through `/media` with the phone's
  token (`MediaLoader`, no image library); a tap opens them full screen (swipe, pinch and double-tap zoom, videos in a
  VideoView). Voice messages play from `/media?voice=`.
- Bots: the Bots section under Active from `GET /api/bots`, grouped by company like the iPhone (`Bots.kt`, tested). A
  Bot idle between wake-ups is not listed in Flows.
- Settings › Behavior: "Open the next task after a decision" (this phone), "Working as its own chip" and Voice input
  (the person's settings on the server, `POST /api/settings/working-chip` and `/voice`). With the chip on, the list has
  five segments (Needs you, Working, Later, Archive, Flows).
- Offline: when the Taskdesk does not answer, the app shows what it has and sends nothing ("Offline · view only").
  The task list and the last 30 chats (400 events each) are kept in the app's own files (`ChatCache.kt`, never backed
  up), so the app opens on them at once; Unpair deletes them.

## Build and try it

```bash
cd android
./gradlew assembleDebug testDebugUnitTest      # needs JDK 17 and the Android SDK (ANDROID_HOME or local.properties)
adb install app/build/outputs/apk/debug/app-debug.apk
```

Or take the `taskdesk-android-debug` artifact of the "Android" workflow run of a pull request. On the computer press
⇧I in Taskdesk and scan the QR code with the phone's camera (Tailscale on the phone); the link opens the app. With
push: set the four `taskdesk.fcm.*` values (android/gradle.properties says where) and the server's
`TASKDESK_SECRET_FCM_KEY`.

## Release (Google Play)

- Package `dev.taskdesk.mobile`, target SDK 36 (Google Play wants API 36 for new apps and updates since 31.08.2026).
  Play App Signing: Google holds the app signing key; we sign with an upload key (RSA 4096, alias `upload`), kept out
  of the repo (the maintainers' key store has a backup). A lost upload key is reset in the Play Console, not lost for good.
- `app/build.gradle.kts` signs `release` only when `TASKDESK_UPLOAD_KEYSTORE` (path), `TASKDESK_UPLOAD_KEYSTORE_PASSWORD`,
  `TASKDESK_UPLOAD_KEY_ALIAS` and `TASKDESK_UPLOAD_KEY_PASSWORD` are set; forks and debug builds build unsigned.
  `-Ptaskdesk.versionCode=` / `-Ptaskdesk.versionName=` set the version.
- `.github/workflows/android-release.yml` releases regularly: every night (02:17 UTC) when something in `android/`
  changed since the last release tag, by hand (track, default `internal`; status `completed`, or `draft` while the
  app itself is still a draft in Play), or on a tag `android-v<version>` (versionName from the tag). versionCode =
  100 + the run number (1 was the first bundle, uploaded by hand); versionName = `android/VERSION` (major.minor) +
  `.` + the versionCode, e.g. `1.0.143`. Raise `android/VERSION` for a bigger step. Builds `bundleRelease` (R8 on), keeps the AAB and `mapping.txt` as the run's artifact and uploads both to
  Play (`r0adkll/upload-google-play`) with "What's new": the subjects of the `android/` commits since the last tag
  (at most 500 characters). Every completed upload is tagged `android-v<versionName>` on its commit, so the next run
  knows what is new.
- Production: once the app works in internal testing, promote a tested internal release in the Play Console (Testing ›
  Internal › Promote), or give the service account "Release to production" and dispatch with track `production`.
- Secrets in the GitHub environment `play`: `ANDROID_UPLOAD_KEYSTORE_B64`, `ANDROID_UPLOAD_KEYSTORE_PASSWORD`,
  `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD`. The Play upload uses no key at all: Workload Identity
  Federation (`google-github-actions/auth`) lets only this repository's `play` environment act as a Google Cloud
  service account that is invited in Play Console › Users and permissions with "Release apps to testing tracks" for
  this app. Its pool's provider is bound to the repository id (survives a rename) and the environment. Environment
  variables (not secrets) of `play`: `PLAY_WIF_PROVIDER` (`projects/<number>/locations/global/workloadIdentityPools/
  <pool>/providers/<provider>`) and `PLAY_SERVICE_ACCOUNT` (its email). Without them the run only builds the signed AAB
  and says so. A fork sets up its own pool and service account (Google's org policy blocks service account keys by
  default, so this is also the path that works on new Google Cloud organizations).
- The demo: "Try the demo" on the pairing screen (`Demo.kt`, tested in `DemoTest`): sample tasks answered inside the
  app (`Api` hands every call of the demo pairing to `Demo.handle`; nothing leaves the phone), so people without a
  Taskdesk and the Play review can use every screen. A reply or a picked step sets the task to work and it comes back
  with a done card after a few seconds. Settings › Leave the demo goes back to pairing. Play Console › App content ›
  Sign in details points the reviewers to it.
- Push: the release build gets the app's Firebase values from the `play` environment's variables `FCM_APP_ID`,
  `FCM_API_KEY`, `FCM_PROJECT_ID`, `FCM_SENDER_ID` (not secret: they end up in the APK); the server sends with the
  project's service account key (`TASKDESK_SECRET_FCM_KEY`). A build without them runs without push and says so.
- The app links the privacy policy (pairing screen and the list's ⋮ menu, `ui/Privacy.kt`), as Play requires.

Files: `Pairing.kt` (link, tailnet check, Keystore token), `api/` (models, client), `ViewRule.kt` (the list rule),
`Dock.kt` (card rules), `RemindTimes.kt` (reminder presets), `Store.kt` (polling, reply, actions, toast), `ui/` (theme,
pairing, list, chat, cards, new task, markdown), `push/` (FCM token, notifications, notification actions).
