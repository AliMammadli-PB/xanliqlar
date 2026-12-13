#!/bin/bash
# Wialon tokenini .env faylına yazır və xidməti yenidən başladır. Token gizli soruşulur.
cd "$(dirname "$0")"
read -rsp "Wialon token: " T; echo
[ -n "$T" ] || { echo "Token boşdur"; exit 1; }
grep -q '^WIALON_TOKEN=' .env && sed -i "s|^WIALON_TOKEN=.*|WIALON_TOKEN=$T|" .env || echo "WIALON_TOKEN=$T" >> .env
pm2 restart xanliqlar-app >/dev/null && echo "Token yazıldı, xidmət yenidən başladı."
