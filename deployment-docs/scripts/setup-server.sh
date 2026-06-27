#!/bin/bash
# ============================================
# Shiffa — Complete Server Setup Script
# Run this on a fresh Ubuntu 22.04 LTS server
#
# USAGE: sudo ./setup-server.sh
# ============================================

set -euo pipefail

# Check if running as root
if [ "$EUID" -ne 0 ]; then
  echo "Please run as root (use sudo)"
  exit 1
fi

echo "========================================"
echo " Starting Shiffa Server Provisioning..."
echo "========================================"

# ── 1. Create Deploy User ─────────────────────
echo "1. Creating deploy user..."
if id "deploy" &>/dev/null; then
    echo "deploy user already exists."
else
    # Create user with a locked password (only SSH keys allowed)
    useradd -m -s /bin/bash deploy
    usermod -aG sudo deploy
    # Passwordless sudo for deploy user (optional, but convenient for automation)
    echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy
    chmod 0440 /etc/sudoers.d/deploy
    
    mkdir -p /home/deploy/.ssh
    # You will need to manually add your SSH key to /home/deploy/.ssh/authorized_keys
    touch /home/deploy/.ssh/authorized_keys
    chmod 700 /home/deploy/.ssh
    chmod 600 /home/deploy/.ssh/authorized_keys
    chown -R deploy:deploy /home/deploy/.ssh
fi

# ── 2. Update System ──────────────────────────
echo "2. Updating system packages..."
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get upgrade -y

# Install essential tools
apt-get install -y \
    curl wget git jq htop fail2ban ufw \
    apt-transport-https ca-certificates gnupg lsb-release

# ── 3. Install Docker ─────────────────────────
echo "3. Installing Docker..."
if command -v docker &>/dev/null; then
    echo "Docker is already installed."
else
    # Add Docker's official GPG key
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    chmod a+r /etc/apt/keyrings/docker.gpg

    # Set up the repository
    echo \
      "deb [arch="$(dpkg --print-architecture)" signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
      "$(. /etc/os-release && echo "$VERSION_CODENAME")" stable" | \
      tee /etc/apt/sources.list.d/docker.list > /dev/null

    # Install Docker Engine
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

    # Add deploy user to docker group
    usermod -aG docker deploy
    
    # Configure Docker daemon for UFW compatibility and log rotation
    cat > /etc/docker/daemon.json <<EOF
{
  "iptables": false,
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "20m",
    "max-file": "5"
  }
}
EOF
    systemctl restart docker
fi

# ── 4. Setup Firewall (UFW) ───────────────────
echo "4. Configuring Firewall..."
# Reset UFW
ufw --force reset

# Default policies
ufw default deny incoming
ufw default allow outgoing

# Allow specific ports
ufw allow 2222/tcp comment 'SSH Custom Port'
ufw allow 80/tcp comment 'HTTP'
ufw allow 443/tcp comment 'HTTPS'

# Fix Docker networking issue with UFW
echo "
*nat
:POSTROUTING ACCEPT [0:0]
-A POSTROUTING -s 172.16.0.0/12 -o eth0 -j MASQUERADE
COMMIT
" >> /etc/ufw/after.rules

# Note: We do NOT enable UFW here automatically. 
# You should verify your SSH key works on port 2222 before enabling!

# ── 5. Setup Project Structure ────────────────
echo "5. Creating project directories..."
mkdir -p /opt/shiffa/backend
mkdir -p /opt/shiffa/frontend
mkdir -p /opt/shiffa/nginx/sites
mkdir -p /opt/shiffa/monitoring
mkdir -p /opt/shiffa/backups/daily
mkdir -p /opt/shiffa/backups/weekly
mkdir -p /opt/shiffa/backups/monthly

chown -R deploy:deploy /opt/shiffa
chmod -R 755 /opt/shiffa

# ── 6. Setup Swap File ────────────────────────
echo "6. Configuring 2GB Swap file..."
if [ -f /swapfile ]; then
    echo "Swapfile already exists."
else
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
    
    # Optimize swappiness (prefer RAM over swap)
    sysctl vm.swappiness=10
    echo 'vm.swappiness=10' >> /etc/sysctl.conf
fi

# ── 7. Setup Fail2Ban ─────────────────────────
echo "7. Configuring Fail2Ban..."
cat > /etc/fail2ban/jail.local <<EOF
[DEFAULT]
bantime = 3600
findtime = 600
maxretry = 3

[sshd]
enabled = true
port = 2222
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
EOF

systemctl enable fail2ban
systemctl restart fail2ban

echo "========================================"
echo " ✅ Provisioning script completed! "
echo "========================================"
echo ""
echo "NEXT STEPS:"
echo "1. On your local machine, add your public key to the server:"
echo "   ssh-copy-id deploy@<YOUR_SERVER_IP>"
echo ""
echo "2. Edit /etc/ssh/sshd_config:"
echo "   Change 'Port 22' to 'Port 2222'"
echo "   Set 'PasswordAuthentication no'"
echo "   Set 'PermitRootLogin no'"
echo "   Restart SSH: sudo systemctl restart sshd"
echo ""
echo "3. VERIFY you can login on port 2222 with your SSH key!"
echo ""
echo "4. ONLY THEN, enable the firewall:"
echo "   sudo ufw enable"
echo ""
echo "5. Switch to deploy user:"
echo "   su - deploy"
echo "   cd /opt/shiffa"
echo "   git clone <your-backend-repo> backend"
echo "   git clone <your-frontend-repo> frontend"
