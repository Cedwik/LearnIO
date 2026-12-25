#!/usr/bin/env bash
# Remonte la copie d'essai (monter.sh) et la sert sur http://127.0.0.1:8771/ ; arrête d'abord le serveur précédent de ce port.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
if [ -f /tmp/learnio-doigt.pid ]; then kill "$(cat /tmp/learnio-doigt.pid)" 2>/dev/null || true; sleep 0.3; fi
"$ICI/monter.sh" >/dev/null
cd /tmp/learnio-doigt/site
setsid nohup python3 -m http.server 8771 --bind 127.0.0.1 >/dev/null 2>&1 < /dev/null &
echo $! > /tmp/learnio-doigt.pid
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null http://127.0.0.1:8771/sonde.js && break; sleep 0.3; done
curl -s -o /dev/null -w "copie servie (%{http_code})\n" http://127.0.0.1:8771/sonde.js
