# 4️⃣ SSH Hardening — Locking Down Remote Access

## Why This Matters

SSH is **the front door** to your VPS. If an attacker gets SSH access, they own
everything — your database, your patient data, your app. Default SSH configurations
are dangerously permissive.

---

## Step 1: Create a Deploy User (Never Use Root)

```bash
# As root on the VPS:
adduser deploy
usermod -aG sudo deploy

# Test the user can sudo
su - deploy
sudo whoami    # Should output: root
```

**Why?** — The `root` account is the #1 target for brute-force attacks. Every attacker
tries `root` first. A custom username (`deploy`) is one more thing they have to guess.

---

## Step 2: Set Up SSH Key Authentication

### On Your Local Machine (Windows/Mac/Linux):

```bash
# Generate an Ed25519 key pair (most secure modern algorithm)
ssh-keygen -t ed25519 -C "shiffa-deploy" -f ~/.ssh/shiffa_deploy

# This creates:
# ~/.ssh/shiffa_deploy       ← Private key (NEVER share)
# ~/.ssh/shiffa_deploy.pub   ← Public key (goes on the VPS)
```

**Why Ed25519?** — It's faster, more secure, and produces shorter keys than RSA.
It's the recommended algorithm by OpenSSH since 2014.

### Copy the Public Key to the VPS:

```bash
# From your local machine:
ssh-copy-id -i ~/.ssh/shiffa_deploy.pub deploy@YOUR_VPS_IP

# Or manually:
cat ~/.ssh/shiffa_deploy.pub
# Copy the output, then on the VPS as deploy user:
mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo "YOUR_PUBLIC_KEY_HERE" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

### Test Key Login Before Disabling Passwords:

```bash
ssh -i ~/.ssh/shiffa_deploy deploy@YOUR_VPS_IP
# Should log in without asking for a password
```

> [!CAUTION]
> **DO NOT proceed to Step 3 until key login works!** If you disable password
> auth and your key doesn't work, you'll be locked out of your VPS permanently.

---

## Step 3: Harden sshd_config

```bash
# On the VPS as root:
sudo cp /etc/ssh/sshd_config /etc/ssh/sshd_config.backup
sudo nano /etc/ssh/sshd_config
```

Apply these changes:

```sshd_config
# ── Port ──────────────────────────────────────────────
Port 2222
# WHY: Default port 22 gets thousands of bot attacks per day.
# Changing it eliminates 99% of automated scans.
# Not security-by-obscurity — it's noise reduction.

# ── Authentication ────────────────────────────────────
PermitRootLogin no
# WHY: Root is the most targeted account. Force using 'deploy' + sudo.

PasswordAuthentication no
# WHY: Passwords can be brute-forced. SSH keys are virtually unbreakable
# (Ed25519 is 256-bit elliptic curve — would take billions of years to crack).

PubkeyAuthentication yes
# WHY: Explicitly enable key-based authentication.

AuthenticationMethods publickey
# WHY: ONLY allow public key auth. No fallback to password or keyboard-interactive.

MaxAuthTries 3
# WHY: Lock out after 3 failed attempts. Slows brute-force attacks.

LoginGraceTime 30
# WHY: Close connection if not authenticated within 30 seconds.
# Default (120s) wastes resources on hanging connections.

# ── Disable Unused Features ──────────────────────────
X11Forwarding no
# WHY: X11 is a GUI forwarding protocol. Your VPS is headless. No need.

AllowTcpForwarding no
# WHY: Prevents attackers from using your VPS as a tunnel/proxy.

PermitEmptyPasswords no
# WHY: Self-explanatory. Never allow empty passwords.

ChallengeResponseAuthentication no
# WHY: Another password-based auth method. Disable it.

UsePAM no
# WHY: We don't use PAM for SSH auth. Reduces attack surface.

# ── Session Limits ───────────────────────────────────
ClientAliveInterval 300
ClientAliveCountMax 2
# WHY: Disconnect idle sessions after 10 minutes (300s × 2 = 600s).
# Prevents stale sessions from being hijacked.

MaxSessions 3
# WHY: Limit concurrent SSH sessions per connection.

# ── Restrict Users ───────────────────────────────────
AllowUsers deploy
# WHY: Only the 'deploy' user can SSH in. All other system users are blocked.
```

### Apply the Changes:

```bash
# Test the configuration first (catches syntax errors)
sudo sshd -t
# Should output nothing if config is valid

# Restart SSH
sudo systemctl restart sshd
```

> [!WARNING]
> **Keep your current SSH session open!** Open a NEW terminal and test:
> ```bash
> ssh -i ~/.ssh/shiffa_deploy -p 2222 deploy@YOUR_VPS_IP
> ```
> If the new connection works, you're safe. If not, use the existing session to fix it.

---

## Step 4: Install and Configure Fail2Ban

Fail2Ban monitors SSH logs and automatically bans IPs that fail too many login attempts.

```bash
sudo apt install -y fail2ban
sudo cp /etc/fail2ban/jail.conf /etc/fail2ban/jail.local
sudo nano /etc/fail2ban/jail.local
```

Add/modify these settings:

```ini
[DEFAULT]
# Ban for 1 hour after failures
bantime = 3600
# Within a 10-minute window
findtime = 600
# After 3 failed attempts
maxretry = 3
# Send ban notifications via email (optional)
# destemail = admin@shiffa.online
# action = %(action_mwl)s

[sshd]
enabled = true
port = 2222
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
bantime = 3600
```

**Why Fail2Ban?**
- Changing the port stops bots, but not targeted attacks
- Fail2Ban stops targeted attacks by banning their IP after 3 failures
- The attacker has to wait 1 hour and switch to a new IP
- With `maxretry = 3`, it's virtually impossible to brute-force

```bash
# Start Fail2Ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban

# Check status
sudo fail2ban-client status sshd
```

---

## Step 5: Set Up an SSH Config on Your Local Machine

Save time by creating an SSH config:

```bash
# On your local machine:
nano ~/.ssh/config
```

```sshconfig
Host shiffa
    HostName shiffa.online
    User deploy
    Port 2222
    IdentityFile ~/.ssh/shiffa_deploy
    IdentitiesOnly yes
    ServerAliveInterval 60
    ServerAliveCountMax 3
```

Now you can connect with just:

```bash
ssh shiffa
```

---

## Step 6: (Optional) Two-Factor Authentication

For maximum security, add TOTP (Google Authenticator) as a second factor:

```bash
sudo apt install -y libpam-google-authenticator

# As deploy user:
google-authenticator
# Answer: y, y, y, n, y (Time-based, update file, disallow reuse, no rate-limit, emergency codes)
```

Then update `/etc/ssh/sshd_config`:

```sshd_config
AuthenticationMethods publickey,keyboard-interactive
ChallengeResponseAuthentication yes
UsePAM yes
```

And `/etc/pam.d/sshd`:

```
auth required pam_google_authenticator.so
```

> [!NOTE]
> 2FA is optional but recommended. It means even if someone steals your SSH key,
> they still need your phone to log in.

---

## Summary of Changes

| Setting | Before (Default) | After (Hardened) | Impact |
|---------|-----------------|------------------|--------|
| Port | 22 | 2222 | Eliminates 99% of bot scans |
| Root login | yes | no | Blocks most common attack vector |
| Password auth | yes | **no** | Keys only — unbreakable |
| Max auth tries | 6 | 3 | Faster lockout |
| Login grace time | 120s | 30s | Less resource waste |
| Fail2Ban | not installed | 3 attempts → 1hr ban | Stops targeted attacks |
| Allowed users | all | deploy only | Minimal access |

---

## Verification Checklist

- [ ] `deploy` user created with sudo access
- [ ] SSH key pair generated (Ed25519)
- [ ] Key-based login works
- [ ] Password authentication disabled
- [ ] Root login disabled
- [ ] SSH port changed to 2222
- [ ] Fail2Ban installed and active
- [ ] SSH config shortcut set up locally
- [ ] Old SSH session test: locked out with password? ✅
