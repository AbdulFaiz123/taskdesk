# shellcheck shell=bash
# Update channel of a Taskdesk install, shared by update-mac.sh and update-server.sh (sourced, not run).
#
#   stable  the newest release tag vX.Y.Z (the default for a new install from the public repository)
#   beta    the newest beta tag vX.Y.Z-beta.N, or the newest vX.Y.Z when that is newer (beta gets every release too)
#   edge    the newest commit of origin's trunk: every merge goes live within minutes (the maintainers' own installs)
#   trunk   the old name of edge, accepted everywhere (channel files from before say it; keep until at least 2027-06-30)
#
# Where the channel comes from, first match wins:
#   1. TASKDESK_UPDATE_CHANNEL=stable|beta|edge in the environment
#   2. the channel file (Mac: ~/.taskdesk/update-channel, server: /etc/taskdesk/update-channel), one word
#   3. an install that existed before channels did: edge (it kept following the trunk, as before)
#   4. scripts/update-channel.default in the checkout (a local, untracked file of a maintainer: edge)
#   5. stable
# Every case writes the result into a missing channel file (case 1 too), so a later change of the repository does not switch an install.
# Switching: write the other word into the file. No channel ever goes back to an older commit: moving from edge to
# beta or stable stays on the running commit until a tag is newer than it.

# td_channel_word <word>: the channel a word names (trunk is edge), nothing for an unknown word.
td_channel_word() {
  case "$1" in
    stable | beta | edge) printf '%s\n' "$1" ;;
    trunk) printf 'edge\n' ;;
  esac
}

# td_update_channel <channel file> <existing install: 0|1> <checkout dir>: prints the channel (stable, beta or edge).
td_update_channel() {
  local file="$1" existing="$2" dir="$3" c="${TASKDESK_UPDATE_CHANNEL:-}" w
  if [ -z "$c" ] && [ -f "$file" ]; then c="$(tr -d ' \t\r\n' < "$file")"; fi
  if [ -z "$c" ]; then
    if [ "$existing" = 1 ]; then
      c=edge
    elif [ -f "$dir/scripts/update-channel.default" ]; then
      c="$(tr -d ' \t\r\n' < "$dir/scripts/update-channel.default")"
    fi
    c="$(td_channel_word "$c")"
    [ -n "$c" ] || c=stable
    { mkdir -p "$(dirname "$file")" && printf '%s\n' "$c" > "$file"; } 2>/dev/null || true
  fi
  w="$(td_channel_word "$c")"
  if [ -z "$w" ]; then
    echo "Unknown update channel \"$c\" (in TASKDESK_UPDATE_CHANNEL or $file): use stable, beta or edge." >&2
    return 2
  fi
  # A new install started with TASKDESK_UPDATE_CHANNEL (curl … | sudo TASKDESK_UPDATE_CHANNEL=beta bash) keeps that
  # channel: the timer's later runs have no such variable and read the file.
  if [ ! -f "$file" ]; then { mkdir -p "$(dirname "$file")" && printf '%s\n' "$w" > "$file"; } 2>/dev/null || true; fi
  printf '%s\n' "$w"
}

# The newest release tag of the tag names on stdin: vX.Y.Z only (no pre-releases), compared as numbers.
td_newest_release() {
  { grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' || true; } | sed 's/^v//' \
    | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | sed '/./s/^/v/'
}

# The newest tag for beta of the tag names on stdin: vX.Y.Z-beta.N or vX.Y.Z, compared as versions (a release X.Y.Z is
# newer than every X.Y.Z-beta.N; the betas of one version by their number). Other pre-releases are left out.
td_newest_beta() {
  { grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-beta\.(0|[1-9][0-9]*))?$' || true; } \
    | sed -E 's/^v([0-9]+)\.([0-9]+)\.([0-9]+)-beta\.([0-9]+)$/\1 \2 \3 0 \4 &/; s/^v([0-9]+)\.([0-9]+)\.([0-9]+)$/\1 \2 \3 1 0 &/' \
    | sort -k1,1n -k2,2n -k3,3n -k4,4n -k5,5n | tail -n 1 | awk '{print $6}'
}

# td_update_target <git function> <channel> <running commit or ""> <trunk commit>
# Prints "<commit> <label>": what to install. edge: the trunk commit (label "trunk"). stable: the newest release tag;
# beta: the newest beta or release tag. The tag must be on the trunk; when the running commit already contains it (an
# install that came from edge, or from a newer beta), the running commit.
# Returns 4 when the channel has no tag yet, 5 when its newest tag is not on the trunk.
td_update_target() {
  local git="$1" ch="$2" cur="$3" trunk="$4" tag new
  case "$ch" in edge | trunk) printf '%s %s\n' "$trunk" trunk; return 0 ;; esac
  if [ "$ch" = beta ]; then
    tag="$("$git" tag -l 'v*' | td_newest_beta)"
  else
    tag="$("$git" tag -l 'v*' | td_newest_release)"
  fi
  [ -n "$tag" ] || return 4
  new="$("$git" rev-parse "$tag^{commit}")"
  if ! "$git" merge-base --is-ancestor "$new" "$trunk"; then
    echo "Release $tag is not on the trunk: not installing it." >&2
    return 5
  fi
  if [ -n "$cur" ] && [ "$new" != "$cur" ] && "$git" merge-base --is-ancestor "$new" "$cur" 2>/dev/null; then new="$cur"; fi
  printf '%s %s\n' "$new" "$tag"
}
