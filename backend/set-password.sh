#!/bin/bash
# İstifadə: ./set-password.sh <login>  — parol gizli soruşulur, heç yerə yazılmır.
cd "$(dirname "$0")"
read -rsp "Yeni parol: " P; echo
printf '%s' "$P" | ./xanliqlar-server --set-password "$1"
