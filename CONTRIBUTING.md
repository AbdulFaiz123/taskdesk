# Contributing to Taskdesk

Thanks for your interest. Bug reports, ideas and pull requests are welcome.

- **Questions and setup help:** [Discussions](https://github.com/linedesk/taskdesk-oss/discussions).
- **Bugs and ideas:** open an issue with the templates.
- **Security issues:** do not open a public issue. See [SECURITY.md](SECURITY.md).
- **Bigger changes:** open an issue first, so we can agree on the approach before you spend time on it.

## Report with your agent (the preferred way)

Taskdesk is built with coding agents, and the easiest way to report a bug or an idea is to let one do it. In Taskdesk, Report a bug (⇧Q) › Take it to GitHub, or Fix it on GitHub on an error card, starts a task that does the steps below with your GitHub login. Any other agent can follow them too:

1. Search open and closed issues and pull requests first. Already there: add what is new as a comment instead of a new issue.
2. Open the issue with the matching template (bug report or feature request), with the error, the stack trace and the versions.
3. Post nothing private: issues are public. No names, emails, hosts, IP addresses, home paths, tokens, chat text or customer data.
4. When you can fix it: a branch with the change and a test, `pnpm typecheck` and `pnpm test`, signed-off commits (below), and a pull request that says `Fixes #<issue>`. Ideas bigger than a small change: the issue first.
5. Leave the merge to the maintainers.

Taskdesk can also send a report privately to the team (Send privately); use that for anything you do not want in public.

## Develop

You need Node 22.18 or newer and pnpm (`pnpm install`, then `pnpm typecheck` and `pnpm test` work on Linux and macOS alike). For the full app with live reload you need macOS and Claude Code with a login. Set up once with `./scripts/install.sh` (see [SETUP.md](SETUP.md)). Taskdesk itself then runs its own copy of the trunk (`~/.taskdesk/app`, updated within minutes of a merge), so your checkout never changes what runs. To develop with live reload, run your checkout instead with `TASKDESK_INSTALL_HERE=1 ./scripts/install.sh` (back to the copy: `./scripts/update-mac.sh`), then:

| You changed | Do this |
| --- | --- |
| `web/` | keep `pnpm watch` running: every save rebuilds `dist/` and the open app reloads |
| `server/` | `pnpm restart` (working tasks resume by themselves) |
| `electron/` or the app icon | `./scripts/install.sh` |

Try things without touching your real tasks on a second instance:

```bash
env -u TASKDESK_SOCKET -u TASKDESK_ADMIN_SOCKET TASKDESK_DATA=/tmp/td-test TASKDESK_PORT=5271 node server/index.ts   # then open http://127.0.0.1:5271
```

`env -u TASKDESK_SOCKET -u TASKDESK_ADMIN_SOCKET` keeps a second instance off the running service's unix sockets (on a server they are in the service's environment). A test instance must never use them; give it socket paths of its own under a fresh tmp dir when you test the sockets.

[CLAUDE.md](CLAUDE.md) explains the files and the rules of the code base. It is written for coding agents, but it is the best map for people too.

## Pull requests

- One topic per pull request. Describe what changes for the person who uses Taskdesk, and how you checked it.
- Before you push: `pnpm typecheck` and `pnpm test`. CI runs both and a build.
- UI changes: add a screenshot or a short video.
- Keyboard first: every new action gets a key, shows it in its tooltip and is listed in the `?` help and the ⌘K palette.
- No keys, tokens or personal data in code, tests or fixtures.
- Pull requests are squash-merged.

## Sign-off (DCO)

Every commit in a pull request needs a sign-off. Add it with `git commit -s`; it puts a `Signed-off-by: Your Name <you@example.com>` line under the commit message.

With the sign-off you confirm the [Developer Certificate of Origin](https://developercertificate.org): you wrote the change or have the right to submit it. Your contribution is licensed under the project's [MIT license](LICENSE), and you keep the copyright to your work. There is nothing else to sign.

## Conduct

Be kind and assume good intent. The [Code of Conduct](CODE_OF_CONDUCT.md) applies everywhere in the project.
