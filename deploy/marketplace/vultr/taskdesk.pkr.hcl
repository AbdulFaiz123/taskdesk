# Optional: Packer template for a SNAPSHOT build of Taskdesk for the Vultr Marketplace (the layout of Vultr's
# packer-example in the repository vultr/vultr-marketplace). Vultr recommends "imageless" apps (vendor-data.sh) whenever
# the app can install at boot; use this only for the faster first start (about 2 to 3 minutes instead of 10 to 15).
#
#   export VULTR_API_KEY=...            # a key of the account that publishes the app; its IP must be on the API ACL
#   packer init deploy/marketplace/vultr
#   packer build deploy/marketplace/vultr
#
# The image has everything installed but sets up no network and holds no person, key or data. The first root SSH login
# (deploy/marketplace/common/taskdesk-first-login.sh) finishes the server with scripts/server/mesh-first.sh.
# Vultr wants the smallest possible filesystem (it can grow one, not shrink it): check `df -h /` in the build log.

packer {
  required_plugins {
    vultr = {
      version = "= 2.7.0"
      source  = "github.com/vultr/vultr"
    }
  }
}

variable "vultr_api_key" {
  type      = string
  default   = "${env("VULTR_API_KEY")}"
  sensitive = true
}

variable "taskdesk_ref" {
  type        = string
  default     = ""
  description = "Branch, tag or commit to build from (default: the newest release, else the trunk)"
}

variable "plan_id" {
  type        = string
  default     = "marketplace-2c-2gb"
  description = "Vultr's build plan for Marketplace snapshots; use vc2-2c-4gb if the install does not fit its disk"
}

variable "region_id" {
  type    = string
  default = "ewr"
}

locals {
  stamp = formatdate("YYYYMMDD-hhmm", timestamp())
  # Vultr's helper functions (clean_system and more) at a fixed commit, checked by their SHA-256 before they run.
  vm_commit = "95768fc9438ac0024be291d328beca5844181c88"
  vm_base   = "https://raw.githubusercontent.com/vultr/vultr-marketplace/${local.vm_commit}/helper-scripts"
  sha_help  = "1f0f4b53e64ef4e8af5fa7b3e7af98af56232475e8255d1d0439968a7e252ab3"
}

source "vultr" "taskdesk" {
  api_key              = var.vultr_api_key
  os_id                = "2284" # Ubuntu 24.04 LTS x64 (GET https://api.vultr.com/v2/os)
  plan_id              = var.plan_id
  region_id            = var.region_id
  snapshot_description = "Taskdesk ${local.stamp}"
  ssh_username         = "root"
  state_timeout        = "25m"
}

build {
  sources = ["source.vultr.taskdesk"]

  provisioner "file" {
    source      = "${path.root}/../common/taskdesk-first-login.sh"
    destination = "/etc/profile.d/taskdesk-first-login.sh"
  }

  provisioner "shell" {
    environment_vars = [
      "TASKDESK_IMAGE_BUILD=1",
      "TASKDESK_REF=${var.taskdesk_ref}",
      "DEBIAN_FRONTEND=noninteractive",
    ]
    inline = [
      "cloud-init status --wait || true",
      "curl -fsSL https://taskdesk.dev/install.sh | bash",
      "chmod 0644 /etc/profile.d/taskdesk-first-login.sh",
      "printf '%s\\n' 'Taskdesk is installed. Log in as root over SSH once: it finishes the setup and prints your join code.' > /etc/taskdesk/motd",
      # Nothing of the build machine stays in the image: no tasks, people, sign-ins or tokens.
      "systemctl stop taskdesk taskdesk-browser || true",
      "rm -rf /srv/taskdesk/data/* /home/taskdesk/.claude/.credentials.json",
      "rm -rf /var/lib/tailscale/tailscaled.state",
    ]
  }

  provisioner "shell" {
    inline = [
      "set -e",
      "cd /root",
      "curl -fsSL -o vultr-helper.sh ${local.vm_base}/vultr-helper.sh",
      "echo '${local.sha_help}  vultr-helper.sh' | sha256sum -c -",
      # clean_system updates packages, adds the `vultr` kernel option, wipes keys, logs, history and the machine id,
      # and removes /root/*.sh (the helper itself).
      "bash -c '. /root/vultr-helper.sh; error_detect_on; clean_system'",
    ]
  }
}
