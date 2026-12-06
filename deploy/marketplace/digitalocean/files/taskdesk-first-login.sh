# shellcheck shell=bash
# Taskdesk's 1-Click image: the first interactive root login puts the server on your tailnet and makes you its first
# person (scripts/server/tailnet.sh). Done once: after that this file does nothing. Written by the image build
# (deploy/marketplace/digitalocean); delete it to never be asked.
if [ "$(id -u)" = 0 ] && [ -t 0 ] && [ -t 1 ] && [ ! -f /srv/taskdesk/data/people.json ] \
  && [ -x /opt/taskdesk-deploy/scripts/server/tailnet.sh ] && ! pgrep -f taskdesk-deploy/scripts/bootstrap.sh >/dev/null; then
  echo
  echo "Welcome to Taskdesk. One step left: put this server on your Tailscale tailnet (free for personal use)."
  echo "Tailscale prints a sign-in link; open it on any device and sign in. Ctrl-C skips it for now."
  echo
  /opt/taskdesk-deploy/scripts/server/tailnet.sh || echo "Not finished. Run it again: sudo /opt/taskdesk-deploy/scripts/server/tailnet.sh"
fi
