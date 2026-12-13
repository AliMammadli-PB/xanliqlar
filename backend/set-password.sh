#!/bin/bash
# İstifadə: ./set-password.sh <login>  — parol gizli soruşulur, heç yerə yazılmır.
cd "$(dirname "$0")"
read -rsp "Yeni parol: " P; echo
printf '%s' "$P" | node --env-file=.env server.js --set-password "$1"
