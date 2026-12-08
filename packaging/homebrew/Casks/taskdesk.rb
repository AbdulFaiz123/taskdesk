# DRAFT, not submittable yet. desktop-v* releases have no macOS file today (the Mac app is installed by
# scripts/install.sh together with the service). This cask needs a signed and notarized Taskdesk.app zip per
# architecture on each desktop-v* release, listed in SHA256SUMS. The asset names below are a proposal; the
# sha256 values are placeholders until those files exist. See packaging/README.md.
cask "taskdesk" do
  arch arm: "arm64", intel: "x64"

  version "0.3.51"
  sha256 arm:   "0000000000000000000000000000000000000000000000000000000000000000",
         intel: "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/taskdeskdev/taskdesk/releases/download/desktop-v#{version}/Taskdesk-mac-#{arch}.zip",
      verified: "github.com/taskdeskdev/taskdesk/"
  name "Taskdesk"
  desc "Background Claude Code agents that work until they are done or need you"
  homepage "https://taskdesk.dev/"

  livecheck do
    url :url
    regex(/^desktop[._-]v?(\d+(?:\.\d+)+)$/i)
    strategy :github_releases
  end

  auto_updates true
  depends_on macos: ">= :monterey"

  app "Taskdesk.app"

  zap trash: [
    "~/Library/Application Support/Taskdesk",
    "~/Library/Preferences/com.electron.taskdesk.plist",
    "~/Library/Saved Application State/com.electron.taskdesk.savedState",
  ]
end
