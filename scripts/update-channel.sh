# shellcheck shell=bash
# Update channel of a Taskdesk install, shared by update-mac.sh and update-server.sh (sourced, not run).
#
#   stable  the newest release tag vX.Y.Z (the default for a new install from the public repository)
#   trunk   the newest commit of origin's trunk: every merge goes live within minutes (the maintainers' own installs)
#
# Where the channel comes from, first match wins:
#   1. TASKDESK_UPDATE_CHANNEL=stable|trunk in the environment
#   2. the channel file (Mac: ~/.taskdesk/update-channel, server: /etc/taskdesk/update-channel), one word
#   3. an install that existed before channels did: trunk (it kept following the trunk, as before)
#   4. scripts/update-channel.default in the checkout (only the maintainers' private repository has it: trunk)
#   5. stable
# Cases 3 to 5 write the result into the channel file, so a later change of the repository does not switch an install.
# Switching: write the other word into the file. Neither channel ever goes back to an older commit: moving from trunk to
# stable stays on the running commit until a release is newer than it.

# td_update_channel <channel file> <existing install: 0|1> <checkout dir>: prints the channel.
td_update_channel() {
  local file="$1" existing="$2" dir="$3" c="${TASKDESK_UPDATE_CHANNEL:-}"
  if [ -z "$c" ] && [ -f "$file" ]; then c="$(tr -d ' \t\r\n' < "$file")"; fi
  if [ -z "$c" ]; then
    if [ "$existing" = 1 ]; then
      c=trunk
    elif [ -f "$dir/scripts/update-channel.default" ]; then
      c="$(tr -d ' \t\r\n' < "$dir/scripts/update-channel.default")"
    fi
    case "$c" in stable | trunk) ;; *) c=stable ;; esac
    { mkdir -p "$(dirname "$file")" && printf '%s\n' "$c" > "$file"; } 2>/dev/null || true
  fi
  case "$c" in
    stable | trunk) printf '%s\n' "$c" ;;
    *) echo "Unknown update channel \"$c\" (in TASKDESK_UPDATE_CHANNEL or $file): use stable or trunk." >&2; return 2 ;;
  esac
}

# The newest release tag of the tag names on stdin: vX.Y.Z only (no pre-releases), compared as numbers.
td_newest_release() {
  { grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' || true; } | sed 's/^v//' \
    | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | sed '/./s/^/v/'
}

# td_update_target <git function> <channel> <running commit or ""> <trunk commit>
# Prints "<commit> <label>": what to install. trunk: the trunk commit. stable: the newest release tag, which must be on
# the trunk; when the running commit already contains it (an install that came from the trunk), the running commit.
# Returns 4 when stable has no release yet, 5 when the newest release is not on the trunk.
td_update_target() {
  local git="$1" ch="$2" cur="$3" trunk="$4" tag new
  if [ "$ch" = trunk ]; then printf '%s %s\n' "$trunk" trunk; return 0; fi
  tag="$("$git" tag -l 'v*' | td_newest_release)"
  [ -n "$tag" ] || return 4
  new="$("$git" rev-parse "$tag^{commit}")"
  if ! "$git" merge-base --is-ancestor "$new" "$trunk"; then
    echo "Release $tag is not on the trunk: not installing it." >&2
    return 5
  fi
  if [ -n "$cur" ] && [ "$new" != "$cur" ] && "$git" merge-base --is-ancestor "$new" "$cur" 2>/dev/null; then new="$cur"; fi
  printf '%s %s\n' "$new" "$tag"
}
