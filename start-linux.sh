#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Нужен Node.js 18+ (https://nodejs.org)"; exit 1; }
# Для доступа с другого ПК: HOST=0.0.0.0 ADMIN_TOKEN=пароль ./start-linux.sh
node server.js
