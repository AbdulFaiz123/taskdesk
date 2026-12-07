package mobile

// Android denies apps the netlink socket that Go's net.Interfaces needs, so tsnet cannot start without this:
// Tailscale's own fallback (one interface from the outbound route), meant for tsnet apps on Android. The file name
// limits it to Android builds (the package has no files for iOS).
import _ "tailscale.com/feature/androidbin"
