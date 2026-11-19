#!/usr/bin/env bash
# Shiffa imaging gateway installer for Linux (recommended for a dedicated gateway PC).
#
#   curl -fsSL {{API_BASE}}/dicom-agent/install/latest.sh | sudo bash
#
# Installs or updates Orthanc + the Shiffa agent in /opt/shiffa-gateway.
# Requires Docker Engine with the compose plugin.
set -euo pipefail

API_BASE="{{API_BASE}}"
INSTALL_DIR="/opt/shiffa-gateway"

say()  { printf '\n\033[1;33m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[0;32m%s\033[0m\n' "$*"; }
fail() { printf '\n  \033[0;31m[ERROR] %s\033[0m\n\n' "$*"; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run as root (sudo)."

say "[1/6] Checking prerequisites"
command -v docker >/dev/null || fail "Docker is not installed: https://docs.docker.com/engine/install/"
docker info >/dev/null 2>&1 || fail "Docker is not running: systemctl start docker"
docker compose version >/dev/null 2>&1 || fail "The docker compose plugin is missing."
command -v curl >/dev/null || fail "curl is required."
command -v sha256sum >/dev/null || fail "sha256sum is required."
systemctl enable docker >/dev/null 2>&1 || true
ok "Docker is ready and starts at boot."

say "[2/6] Looking for an existing installation"
IS_UPDATE=0
[ -f "$INSTALL_DIR/.env" ] && IS_UPDATE=1
[ $IS_UPDATE -eq 1 ] && ok "Existing installation: updating (credentials kept)." || ok "New installation."

ACTIVATION_CODE=""
if [ $IS_UPDATE -eq 0 ]; then
  say "[3/6] Activation"
  # stdin is the script when piped from curl: read from the terminal.
  read -r -p "  Activation code (Shiffa > Settings > Imaging gateway): " ACTIVATION_CODE </dev/tty
  ACTIVATION_CODE="$(echo "$ACTIVATION_CODE" | tr -d '[:space:]' | tr '[:lower:]' '[:upper:]')"
  [ -n "$ACTIVATION_CODE" ] || fail "The activation code cannot be empty."
fi

say "[4/6] Downloading the gateway from $API_BASE"
mkdir -p "$INSTALL_DIR"
MANIFEST="$(curl -fsSL "$API_BASE/dicom-agent/assets/manifest.json")" || fail "Cannot reach Shiffa at $API_BASE."
echo "$MANIFEST" | grep -o '"name":"[^"]*","sha256":"[^"]*"' | while IFS= read -r line; do
  name="$(echo "$line" | sed -E 's/"name":"([^"]*)".*/\1/')"
  sum="$(echo "$line" | sed -E 's/.*"sha256":"([^"]*)"/\1/')"
  curl -fsSL "$API_BASE/dicom-agent/assets/$name" -o "$INSTALL_DIR/$name"
  echo "$sum  $INSTALL_DIR/$name" | sha256sum -c --quiet - || fail "Checksum mismatch for $name."
  ok "$name (verified)"
done

say "[5/6] Writing configuration"
LAN_IPS="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.' | grep -v '^127\.' | grep -v '^172\.1[7-9]\.' | paste -sd, - || true)"
if [ $IS_UPDATE -eq 1 ]; then
  grep -vE '^(SHIFFA_API_URL|HOST_LAN_IPS|ACTIVATION_CODE)=' "$INSTALL_DIR/.env" > "$INSTALL_DIR/.env.tmp" || true
  { echo "SHIFFA_API_URL=$API_BASE"; echo "HOST_LAN_IPS=$LAN_IPS"; } >> "$INSTALL_DIR/.env.tmp"
  mv "$INSTALL_DIR/.env.tmp" "$INSTALL_DIR/.env"
else
  ORTHANC_PASS="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')"
  cat > "$INSTALL_DIR/.env" <<EOF
SHIFFA_API_URL=$API_BASE
ACTIVATION_CODE=$ACTIVATION_CODE
ORTHANC_PASS=$ORTHANC_PASS
HOST_LAN_IPS=$LAN_IPS
EOF
fi
chmod 600 "$INSTALL_DIR/.env"
ok "Configuration saved. LAN address(es): $LAN_IPS"

say "[6/6] Starting the gateway"
cd "$INSTALL_DIR"
docker compose up -d --build || fail "The gateway did not start: docker compose logs"

# Watchdog: every 5 minutes (and at boot), start any stopped service of the
# stack, including after a manual "docker stop".
DOCKER_BIN="$(command -v docker)"
cat > /etc/systemd/system/shiffa-gateway-watchdog.service <<UNIT
[Unit]
Description=Shiffa imaging gateway watchdog
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=$INSTALL_DIR
ExecStart=$DOCKER_BIN compose up -d
UNIT
cat > /etc/systemd/system/shiffa-gateway-watchdog.timer <<UNIT
[Unit]
Description=Check the Shiffa imaging gateway every 5 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now shiffa-gateway-watchdog.timer >/dev/null 2>&1 && ok "Watchdog enabled (checks the gateway every 5 minutes)." || true

if [ $IS_UPDATE -eq 0 ]; then
  echo "  Waiting for the gateway to connect to Shiffa..."
  CONNECTED=0
  for _ in $(seq 1 24); do
    sleep 5
    if docker logs shiffa_agent 2>&1 | grep -q "Bootstrap successful"; then CONNECTED=1; break; fi
  done
  sed -i '/^ACTIVATION_CODE=/d' "$INSTALL_DIR/.env"   # single-use code
  [ $CONNECTED -eq 1 ] || fail "The gateway could not activate. Generate a new code in Shiffa and run this again."
fi

printf '\n\033[0;32mInstallation complete.\033[0m Status: Shiffa > Settings > Imaging gateway\n'
printf 'On each scanner add a DICOM node (worklist + storage): Host %s  Port 4242  AE title SHIFFA\n\n' "$LAN_IPS"
