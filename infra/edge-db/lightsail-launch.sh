#!/bin/sh
# HIMMIH edge-db tunnel host — first-boot script for AWS Lightsail (Ubuntu 24.04 LTS), POSIX sh.
#
# WHY A SECOND TEMPLATE: Lightsail does not hand the launch script to cloud-init verbatim. It
# PREPENDS its own initialisation (SSH CA key registration) and runs the whole file with /bin/sh
# (dash). Measured 2026-10-08 on the first host: a bash script with `set -euo pipefail` died at that
# line ("set: Illegal option -o pipefail", cloud-init "Runparts: 1 failures (part-001)") before
# installing anything. So on Lightsail use THIS file — no bash-isms, `set -eu` only. On Hetzner /
# DigitalOcean user-data, cloud-init.yaml (#cloud-config) is the template.
#
# The host does ONE thing: run the Cloudflare Tunnel connector that lets Hyperdrive reach Supabase.
# Outbound-only: cloudflared dials out to Cloudflare; nothing here listens on the Internet. The
# ingress (what the tunnel forwards to) is managed in Cloudflare, so this file never changes.
#
# RENDER before pasting (never paste as-is): the TUNNEL_TOKEN line below holds the only placeholder —
#   node scripts/edge-db-setup.mjs render-cloud-init --template infra/edge-db/lightsail-launch.sh --out "$TMP/launch.sh"
# or substitute that placeholder by hand with the token `apply` created, into a file OUTSIDE the repo.
set -eu
export DEBIAN_FRONTEND=noninteractive
TUNNEL_TOKEN='__TUNNEL_TOKEN__'
case "$TUNNEL_TOKEN" in __TUNNEL*) echo "launch script not rendered: placeholder still present" >&2; exit 2;; esac

# Wait for first-boot apt activity (apt-daily timer) before touching packages: the classic
# cloud-init race that leaves cloudflared uninstalled.
i=0
while fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 || fuser /var/lib/apt/lists/lock >/dev/null 2>&1; do
  i=$((i+1)); [ "$i" -gt 60 ] && { echo "apt still locked after 5 min" >&2; exit 3; }
  echo "apt busy, waiting..."; sleep 5
done

# 1. OS updates, unattended security upgrades, reboot window 04:30 UTC.
apt-get -o DPkg::Lock::Timeout=300 update
apt-get -y -o DPkg::Lock::Timeout=300 -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" upgrade
apt-get -o DPkg::Lock::Timeout=300 install -y unattended-upgrades ufw curl ca-certificates gnupg
cat >/etc/apt/apt.conf.d/52-himmih-auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF

# 2. SSH: keys only, no root login. WHO may reach port 22 is the provider firewall's decision
#    (Lightsail: Networking → IPv4 Firewall → SSH restricted to the owner's IP, or removed).
mkdir -p /etc/ssh/sshd_config.d
cat >/etc/ssh/sshd_config.d/90-himmih.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
X11Forwarding no
EOF
systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true

# 3. Host firewall: deny everything inbound except rate-limited SSH (the provider firewall is the
#    outer wall; this is the inner one). Outbound stays open: cloudflared needs 443/7844 out.
ufw default deny incoming
ufw default allow outgoing
ufw limit 22/tcp
# __SSH_FROM__ (render-cloud-init --ssh-from <ip> turns this line into a ufw allow rule for that one address)
ufw --force enable

# 4. cloudflared from Cloudflare's signed apt repository (`any` = distribution-independent form).
install -m 0755 -d /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' >/etc/apt/sources.list.d/cloudflared.list
apt-get -o DPkg::Lock::Timeout=300 update
apt-get -o DPkg::Lock::Timeout=300 install -y cloudflared

# 5. The connector as a service (remotely managed tunnel: the token identifies the tunnel; the
#    ingress lives in Cloudflare). The unit file holds the token → root-only. Restart forever.
if [ ! -f /etc/systemd/system/cloudflared.service ]; then
  cloudflared service install "$TUNNEL_TOKEN"
fi
chmod 0600 /etc/systemd/system/cloudflared.service
mkdir -p /etc/systemd/system/cloudflared.service.d
cat >/etc/systemd/system/cloudflared.service.d/override.conf <<'EOF'
[Service]
Restart=always
RestartSec=5
EOF
systemctl daemon-reload
systemctl enable cloudflared
systemctl restart cloudflared

# 6. No other copy of the token on disk: cloud-init keeps the user-data it ran, twice.
unset TUNNEL_TOKEN
shred -u /var/lib/cloud/instance/scripts/part-* 2>/dev/null || true
find /var/lib/cloud/instances -type f -name 'user-data.txt*' -exec shred -u {} \; 2>/dev/null || true
find /var/lib/cloud/instance -type f -name 'user-data.txt*' -exec shred -u {} \; 2>/dev/null || true
echo "himmih edge-db host ready: $(cloudflared --version 2>/dev/null | head -n 1)"
