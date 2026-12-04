# Versions, releases and the public repository

Taskdesk is developed in the maintainers' private repository (`linedesk/taskdesk`). The public repository is made from it with `scripts/export-public.sh`: one fresh commit per export, no private history. Every green commit on the private `master` reaches the public `master` by itself ("Automatic sync" below); a public release (a version tag) still needs the owner's OK.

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
| `trunk` | the newest commit of `master`: every merge within minutes | the maintainers' installs (the private repository has `scripts/update-channel.default` = `trunk`, which the export leaves out) and every install made before channels existed |

The channel is read from `TASKDESK_UPDATE_CHANNEL`, else the channel file (`~/.taskdesk/update-channel` on a Mac, `/etc/taskdesk/update-channel` on a server). The first update writes that file, so a later change of the repository does not switch an install. Neither channel goes back to an older commit: an install that moves from `trunk` to `stable` stays on its commit until a release is newer. The logic is in `scripts/update-channel.sh`, tested in `scripts/update-channel.test.mjs`.

## A release

1. On a branch: update `version` in `package.json` (and `ios/project.yml` if needed), move "Unreleased" in `CHANGELOG.md` to a new section `## X.Y.Z (date)`.
2. Squash-merge it, then tag the merge commit on `master`: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. Export and publish (below).

## Automatic sync

`scripts/sync-public.sh` (private only, `.public-exclude`) runs every 15 minutes on the maintainers' server (a systemd user timer, `taskdesk-sync-public.timer`; no AI). It takes the newest private `master` commit whose private CI is green (tests, Server mode, Secret scan, Private data scan with the denylist; while the tip still runs, the last green commit before it) and:

1. skips the run when that commit is already public;
2. exports it with `REQUIRE_SCANS=1` (`.public-exclude`, `.taskdesk-private` folders, gitleaks, the private-data scanner with the hashed denylist) and stops on any hit;
3. stops when a change merged on the public repository is not in the private repository yet (the sync would undo it: port it first, below). A port counts when a private commit message names it (`linedesk/taskdesk-oss#N`), else when the change is still found in the export;
4. puts the export as one commit (`Private-commit: <sha>` trailer) on the branch `sync-from-private` and opens (or updates) one pull request that merges itself (squash) only when the public repository's required checks pass: "Typecheck, test, build", "Server mode (Linux)", "Secret scan" and "Private data scan" (the `PRIVATE_DENYLIST` secret is set there too), plus GitHub's push protection. A failed check is retried once, then the run stops and says so.

The public `master` takes no direct push, also not from admins (branch protection). So a secret or a private name has to pass the hooks on the maintainer's machine, the private CI, the export's scans and the public CI before anyone can see it. Run it by hand with `scripts/sync-public.sh --dry-run` (shows what it would propose); its log: `journalctl --user -u taskdesk-sync-public`.

Every maintainer's checkout needs the local guards too: `pnpm install` sets the git hooks (`.githooks/`), and the hashed denylist goes to `~/.config/taskdesk/private-denylist.txt`.

## Export to the public repository

```bash
./scripts/export-public.sh --commit vX.Y.Z /tmp/taskdesk-public-vX.Y.Z
```

It copies the tree of that commit (`git archive`), leaves out every path in [`.public-exclude`](../.public-exclude) and every directory with a `.taskdesk-private` file, scans the result with gitleaks and the private-data scanner (`kit/lib/privatescan.mjs tree`: generic rules plus your hashed denylist) and makes one fresh commit. On any hit it stops before the commit. It never pushes. `REQUIRE_SCANS=1` makes a missing gitleaks an error; use it for real exports.

Check the result before anything leaves the machine:

1. Read the list of left-out paths and the file count it prints. New private material goes into `.public-exclude` (or gets a `.taskdesk-private` file) in the private repository, then export again into a new folder.
2. In the exported folder: `pnpm install --frozen-lockfile && pnpm typecheck && pnpm test && pnpm licenses:check`.
3. Search for personal data the scanners may miss: `git grep -n -i -E '@[a-z0-9-]+\.[a-z]{2,}|100\.[0-9]+\.[0-9]+\.[0-9]+|/Users/[a-z]+'`.

Publishing by hand (only for a release or when the automatic sync is off; owner's OK needed):

- **The first time:** create the public repository on GitHub, push the exported commit to `master`, tag it `vX.Y.Z`, then run `./scripts/github-settings.sh` against it (private vulnerability reporting, secret scanning with push protection, Dependabot, branch protection with the required checks "Typecheck, test, build" and "Secret scan").
- **Later releases:** the public repository gets one new commit per release on top of the last one. In a clone of the public repository, replace the tree with the new export (`rsync -a --delete --exclude .git <export>/ <public clone>/`), commit "Taskdesk X.Y.Z", tag `vX.Y.Z`, push both. Then create the GitHub release from the tag with the CHANGELOG section as its notes.
- Pull requests to the public repository: merge them there, then apply the same change to the private repository (`git am` of the patch), so the next export and the automatic sync keep it (the sync refuses to run while one is missing).

## Licenses

`pnpm licenses:check` (also in CI) fails on dependencies with a copyleft or unknown license that are not a reviewed exception in `scripts/licenses-check.mjs`. Today's exceptions:

- `@anthropic-ai/claude-agent-sdk`: proprietary (Anthropic's Commercial Terms); each user installs it from npm.
- `@img/sharp-libvips-*`: LGPL-3.0, a dynamically loaded prebuilt binary (through Baileys).
- `libsignal`: **GPL-3.0**, through Baileys (the WhatsApp chat). Each user installs it from npm and Taskdesk ships no binary that contains it, and the owner decided to keep it; the README says so under License.

Baileys is an unofficial WhatsApp client. Using it breaks WhatsApp's terms and a linked number can be banned; [security-model.md](security-model.md) tells users so. The Geist fonts are under the SIL Open Font License (OFL-1.1), which allows bundling them.

## Before the first public release

1. The export is clean (above), including a review of `kit/` for people's names, company material and hosts.
2. README, SETUP.md and CONTRIBUTING.md work for a stranger: a fresh clone on a Mac without the maintainers' setup installs and runs, and installs on the `stable` channel.
3. The license decision on `libsignal` (above): done, kept and named in the README.
4. `SECURITY.md`'s "Report a vulnerability" button shows on the public repository's Security tab.
