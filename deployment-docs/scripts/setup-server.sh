#!/bin/bash
# ============================================
# Shiffa — Complete Server Setup Script
# Production-ready for Ubuntu 22.04 / 24.04 LTS
#
# USAGE: sudo ./setup-server.sh
# ============================================

set -euo pipefail

# ── 0. Sanity Checks ──────────────────────────
if [ "$EUID" -ne 0 ]; then
  echo "❌ Please run as root (use: sudo ./setup-server.sh)"
  exit 1
fi

echo "========================================"
echo " Starting Shiffa Server Provisioning..."
echo "========================================"

# Detect default network interface (e.g., eth0, ens3, enp1s0)
DEFAULT_IFACE=$(ip route show default 2>/dev/null | awk '{print $5}' | head -n 1 || echo "eth0")
echo "ℹ️ Detected primary network interface: ${DEFAULT_IFACE}"

# ── 1. Create Deploy User ─────────────────────
echo "1. Configuring deploy user..."
if id "deploy" &>/dev/null; then
    echo "deploy user already exists."
else
    # Create user with locked password (only SSH keys allowed)
    useradd -m -s /bin/bash deploy
    usermod -aG sudo deploy
fi

# Ensure passwordless sudo for deploy user
mkdir -p /etc/sudoers.d
echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy
chmod 0440 /etc/sudoers.d/deploy

# Setup SSH directory for deploy user
mkdir -p /home/deploy/.ssh

# Auto-copy your SSH key from root so deploy can log in immediately with the same key!
if [ -f /root/.ssh/authorized_keys ]; then
    cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
    echo "ℹ️ Auto-copied SSH keys from root to deploy user."
else
    touch /home/deploy/.ssh/authorized_keys
fi

chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh

# ── 2. Update System Packages ─────────────────
echo "2. Updating system packages..."
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get upgrade -y

# Install essential tools
DEBIAN_FRONTEND=noninteractive apt-get install -y \
    curl wget git jq htop fail2ban ufw \
    ca-certificates gnupg lsb-release

# ── 3. Install Docker Engine & Compose ────────
echo "3. Configuring Docker Engine..."
if command -v docker &>/dev/null; then
    echo "Docker is already installed."
else
    # Setup official Docker GPG key (non-interactive --yes to prevent prompts)
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
    chmod a+r /etc/apt/keyrings/docker.gpg

    # Setup repository
    ARCH="$(dpkg --print-architecture)"
    CODENAME="$(. /etc/os-release && echo "$VERSION_CODENAME")"
    echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${CODENAME} stable" | \
      tee /etc/apt/sources.list.d/docker.list > /dev/null

    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y \
      docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

# Add deploy user to docker group (always, even if docker was pre-installed)
usermod -aG docker deploy || true

# Configure Docker daemon log rotation
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
    cat > /etc/docker/daemon.json <<EOF
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "20m",
    "max-file": "5"
  }
}
EOF
    systemctl restart docker || true
fi

# ── 4. Setup Firewall (UFW) ───────────────────
echo "4. Configuring Firewall rules..."
# Default policies
ufw default deny incoming
ufw default allow outgoing

# CRITICAL: Allow both default port 22 AND custom port 2222 so you NEVER get locked out!
ufw allow 22/tcp comment 'SSH Default Port'
ufw allow 2222/tcp comment 'SSH Custom Port'
ufw allow 80/tcp comment 'HTTP (Let\'s Encrypt)'
ufw allow 443/tcp comment 'HTTPS'

# NAT forwarding for Docker containers if needed (avoid duplicate lines)
if [ -f /etc/ufw/after.rules ] && ! grep -q "172.16.0.0/12" /etc/ufw/after.rules; then
cat >> /etc/ufw/after.rules <<EOF

*nat
:POSTROUTING ACCEPT [0:0]
-A POSTROUTING -s 172.16.0.0/12 -o ${DEFAULT_IFACE} -j MASQUERADE
COMMIT
EOF
fi

# ── 5. Setup Project Structure ────────────────
echo "5. Creating project directories..."
mkdir -p /opt/shiffa/backend
mkdir -p /opt/shiffa/frontend
mkdir -p /opt/shiffa/nginx/sites
mkdir -p /opt/shiffa/seaweedfs
mkdir -p /opt/shiffa/monitoring
mkdir -p /opt/shiffa/backups/daily
mkdir -p /opt/shiffa/backups/weekly
mkdir -p /opt/shiffa/backups/monthly

chown -R deploy:deploy /opt/shiffa
chmod -R 755 /opt/shiffa

# ── 6. Setup Swap File (2GB) ──────────────────
echo "6. Configuring 2GB Swap file..."
CURRENT_SWAP=$(swapon --show --noheadings | wc -l)
if [ -f /swapfile ] || [ "$CURRENT_SWAP" -gt 0 ]; then
    echo "Swap is already configured."
else
    # Use dd as a safe fallback if fallocate is not supported on the filesystem
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    
    if ! grep -q '/swapfile' /etc/fstab; then
        echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
    
    # Optimize swappiness (prefer RAM over swap)
    sysctl vm.swappiness=10 || true
    if ! grep -q 'vm.swappiness=10' /etc/sysctl.conf; then
        echo 'vm.swappiness=10' >> /etc/sysctl.conf
    fi
fi

# ── 7. Setup Fail2Ban ─────────────────────────
echo "7. Configuring Fail2Ban..."
cat > /etc/fail2ban/jail.local <<EOF
[DEFAULT]
bantime = 3600
findtime = 600
maxretry = 5

[sshd]
enabled = true
# Monitor both port 22 and 2222 during transition
port = 22,2222
mode = normal
EOF

systemctl enable fail2ban || true
systemctl restart fail2ban || true

echo "========================================"
echo " ✅ Provisioning completed successfully!"
echo "========================================"
echo ""
echo "NEXT STEPS:"
echo "1. On your Windows PC, copy your SSH public key to the deploy user:"
echo "   Get-Content ~\\.ssh\\id_rsa.pub"
echo "   Paste it into /home/deploy/.ssh/authorized_keys"
echo ""
echo "2. Enable the firewall safely (port 22 and 2222 are already allowed):"
echo "   sudo ufw --force enable"
echo ""
echo "3. Switch to the deploy user to deploy Shiffa:"
echo "   su - deploy"
echo "   cd /opt/shiffa"
