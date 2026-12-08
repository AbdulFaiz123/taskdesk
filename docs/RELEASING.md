# Versions, releases and the public repository

Taskdesk is developed here, in the public repository (`taskdeskdev/taskdesk`): every change of the maintainers and of contributors is a pull request on this repository, and every commit is public the moment it is pushed. Until December 2026 the maintainers worked in a private repository and exported to this one; that repository is archived and read only (`taskdeskdev/taskdesk-archive`). This repository was called `taskdesk-oss` until then; GitHub sends the old name here. A release (a version tag) needs the owner's OK.

## Versions

- Semantic versions, tagged `vX.Y.Z` on `master` (`v0.3.0`, `v0.3.1`). No pre-release tags on the stable channel (`v0.4.0-rc1` is ignored by updates).
- While Taskdesk is `0.x`, a minor version (`0.3` → `0.4`) may change setup steps or data; a patch version (`0.3.0` → `0.3.1`) only fixes things.
- `version` in `package.json` is the version; `MARKETING_VERSION` in `ios/project.yml` follows it when the iPhone app changed.
- [CHANGELOG.md](../CHANGELOG.md): every release gets a section with what changed for the person who uses Taskdesk. Changes that are merged but not released go under "Unreleased".

## Update channels

Every install updates itself (Mac: the launchd job `dev.taskdesk.update` every 5 minutes; server: `update-server.sh`). The channel decides to what:

| Channel | Installs | Default for |
| --- | --- | --- |
| `stable` | the newest release tag `vX.Y.Z` that is on `master` | new installs from the public repository |
| `trunk` | the newest commit of `master`: every merge within minutes | the maintainers' installs (their channel file says `trunk`; a local, untracked `scripts/update-channel.default` with `trunk` does the same for a new install) and every install made before channels existed |

The channel is read from `TASKDESK_UPDATE_CHANNEL`, else the channel file (`~/.taskdesk/update-channel` on a Mac, `/etc/taskdesk/update-channel` on a server). The first update writes that file, so a later change of the repository does not switch an install. Neither channel goes back to an older commit: an install that moves from `trunk` to `stable` stays on its commit until a release is newer. The logic is in `scripts/update-channel.sh`, tested in `scripts/update-channel.test.mjs`.

## A release

1. On a branch: update `version` in `package.json` (and `ios/project.yml` if needed), move "Unreleased" in `CHANGELOG.md` to a new section `## X.Y.Z (date)`.
2. Squash-merge it, then tag the merge commit on `master`: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. Create the GitHub release from the tag with the CHANGELOG section as its notes.

## The desktop app (Windows, Linux)

The desktop app for Windows and Linux has releases of its own, made by CI without a person:
`.github/workflows/desktop-release.yml` publishes `desktop-v<major.minor of package.json>.<run number>` whenever the
app changed on `master` (electron/, the icons, the build and packaging scripts, the Electron version), never marked
"Latest" (that stays the service's `vX.Y.Z`). One release carries both platforms: the Windows installer, zip,
RELEASES and .nupkg; the Linux AppImages (x86_64, aarch64), .deb and .rpm (amd64/x86_64, arm64/aarch64); and
`SHA256SUMS` of every file. A draft is filled first and published only when every file is there. The release `desktop`
holds the newest files under fixed names (the download links of README and SETUP.md 6b2/6b3). After publishing, the
previous release, installed from GitHub, updates itself to the new one on Windows and as an AppImage. The installed
apps update from these releases (`electron/updater.cjs`). The `desktop-v…` tags are not `v…` tags, so the update
channels above never see them. A run by hand (Actions › Desktop release › Run workflow, `force`) publishes even
without a change.

**Linux package repositories.** The publish job also signs: every .rpm (`rpmsign`), `SHA256SUMS` (`SHA256SUMS.asc`),
apt's index and dnf's `repomd.xml`, all with one GPG key (`scripts/linux-repo.mjs`). apt's flat repository index
(`InRelease`, `Release`, `Release.gpg`, `Packages`, `Packages.gz`) goes onto the release `desktop`, InRelease last;
its `Filename:` lines point into `desktop-v<version>`. dnf's repodata goes there as `rpm-repodata.tar.gz` (every
package's location has `desktop-v<version>` as its base); the website (repository `taskdeskdev/website`, its deploy
checks every 10 minutes) puts it on https://taskdesk.dev under `/rpm/` next to the key and the repository files under `/linux/` (`deploy/linux`; the .deb
and .rpm carry the same files, so an installed package updates with `apt upgrade` / `dnf upgrade`). The job
"Package repositories (apt, dnf)" then waits for the website and installs from both on clean Ubuntu and Fedora containers,
updating the previous release's package (`scripts/linux-repo-check.sh live`).

The key: the armored private key without passphrase is the secret `LINUX_SIGNING_KEY` of the environment
`desktop-release` (deployments from master only); its public half is `deploy/linux/taskdesk.asc`, its fingerprint
`REPO_KEY` in `scripts/desktop-linux.mjs`, and the job refuses to sign when the secret is another key. Keep a copy of
the private key outside GitHub (a secret can be replaced, never read). A new key: make it (`gpg --quick-gen-key
"Taskdesk desktop packages" rsa4096 sign never`), replace `deploy/linux/taskdesk.asc` and `REPO_KEY` in one pull
request, set the secret, and publish. Installed packages know only the old key, so apt and dnf refuse the new index
until people fetch the new `taskdesk.asc` (the key lines of SETUP.md 6b3): change the key only when it is lost or
leaked, and say so in the release notes.

**Code signing** with Azure Artifact Signing (Microsoft's signing service, about $10 a month, Basic tier). Once:

1. Azure portal: a subscription, the resource provider `Microsoft.CodeSigning` registered, then an Artifact Signing
   account (Basic; a region that takes new accounts, e.g. North Europe: West Europe refused new ones in 2026).
2. On the account, give yourself the role "Artifact Signing Identity Verifier", then Identity validation › New ›
   Public, Organization: the company's legal name and address exactly as in the register. Microsoft checks it (from a
   few hours to some days; the person may get a Face Check in Microsoft Authenticator).
3. When the validation is Completed: Certificate profiles › Create › Public Trust, with that validation. Note the
   account name, the profile name and the region's endpoint (`https://neu.codesigning.azure.net` for North Europe, `https://weu.codesigning.azure.net` for West Europe).
4. Microsoft Entra ID › App registrations › New (e.g. `taskdesk-desktop-release`), then its Certificates & secrets ›
   Federated credentials › GitHub Actions: organization and repository of this repo, entity type Environment,
   environment `desktop-release`. No client secret. The subject names the repository by its current name
   (`repo:taskdeskdev/taskdesk:environment:desktop-release`): after a rename add a credential for the new name.
5. On the certificate profile (Access control): role "Artifact Signing Certificate Profile Signer" for that app.
6. GitHub › Settings › Environments › `desktop-release` › variables (not secrets; none of them is a key):
   `AZURE_CLIENT_ID` (the app's Application ID), `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_SIGNING_ENDPOINT`,
   `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`.

From then on every release signs in to Azure with OIDC (`azure/login`), fetches the signing client at a pinned version
(checked to be signed by Microsoft), signs (`scripts/windows-sign.mjs`), checks that Taskdesk.exe and
TaskdeskSetup.exe carry a valid, timestamped signature, and says "signed" in its notes. To publish a signed release at
once: `gh workflow run desktop-release.yml -f force=true`. Without `AZURE_CLIENT_ID` the workflow falls back to a .pfx
(secrets `WINDOWS_CERT_PFX_B64`, `WINDOWS_CERT_PASSWORD`); with neither the release fails, nothing goes out unsigned. CI ("Desktop app (Windows)")
signs every build's second version with a throwaway self-signed certificate, so the signing path is tested on each
change.

## Keeping private data out

Everything pushed here is public at once, also branch names, commit messages and pull request texts, and a public history cannot be taken back. So private material never goes into git: the maintainers' own settings, hosts, keys and notes stay on their machines (the server's env file, `~/.config/taskdesk/`, the kit's key store). The guards, from the first to the last:

1. **The maintainer's checkout:** `pnpm install` sets the git hooks (`.githooks/`): the private-data scanner (`kit/lib/privatescan.mjs`: generic rules plus the hashed denylist in `~/.config/taskdesk/private-denylist.txt`) checks every staged diff, commit message and pushed branch name, and `pre-push` refuses history that is not this repository's (a branch from another clone would publish its whole history). Agents get the same checks as Claude hooks (team profile: `private-scan`, `block-ai-attribution`).
2. **GitHub:** secret scanning with push protection refuses a pushed key.
3. **CI on every pull request:** "Secret scan" (gitleaks over the history of the pull request) and "Private data scan" (the whole tree with `"tree": "block"`, plus the hashed denylist from the `PRIVATE_DENYLIST` secret; forks run without it). Both are required checks, together with "Typecheck, test, build" and "Server mode (Linux)".
4. **`master`:** no direct push, also not for admins (branch protection); changes come only through pull requests whose required checks passed.

Something private got pushed anyway: rotate the secret first (it is compromised from the moment it was public), then remove it from the tree with a pull request, and ask GitHub support to purge cached views when it was personal data.

Secrets the workflows need live in the environment `testflight` (deployments from `master` only), never in plain repository variables: workflow logs are public.

## Pull requests

- From the maintainers: a branch of this repository, squash-merged when the required checks pass (`kit/hooks/merge-needs-green.mjs` guards agents' merges). Deploy right after (CLAUDE.md, "Develop").
- From contributors (forks): review the diff, then squash-merge. Fork pull requests run CI on GitHub's runners without any secret.
- iPhone app: a merge that changes `ios/` starts `.github/workflows/testflight.yml`, which uploads the build to TestFlight.

## Licenses

`pnpm licenses:check` (also in CI) fails on dependencies with a copyleft or unknown license that are not a reviewed exception in `scripts/licenses-check.mjs`. Today's exceptions:

- `@anthropic-ai/claude-agent-sdk`: proprietary (Anthropic's Commercial Terms); each user installs it from npm.
- `@img/sharp-libvips-*`: LGPL-3.0, a dynamically loaded prebuilt binary (through Baileys).
- `libsignal`: **GPL-3.0**, through Baileys (the WhatsApp chat). Each user installs it from npm and Taskdesk ships no binary that contains it, and the owner decided to keep it; the README says so under License.

Baileys is an unofficial WhatsApp client. Using it breaks WhatsApp's terms and a linked number can be banned; [security-model.md](security-model.md) tells users so. The Geist fonts are under the SIL Open Font License (OFL-1.1), which allows bundling them.

## Public release checklist

1. The tree is clean (the scans above), including a review of `kit/` for people's names, company material and hosts.
2. README, SETUP.md and CONTRIBUTING.md work for a stranger: a fresh clone on a Mac without the maintainers' setup installs and runs, and installs on the `stable` channel.
3. The license decision on `libsignal` (above): done, kept and named in the README.
4. `SECURITY.md`'s "Report a vulnerability" button shows on the public repository's Security tab.
