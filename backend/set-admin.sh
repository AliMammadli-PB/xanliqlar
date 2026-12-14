#!/bin/bash
# Super adminin login və parolunu dəyişir. Hər ikisi soruşulur, heç yerə yazılmır.
cd "$(dirname "$0")"
read -rp "Yeni login: " L
read -rsp "Yeni parol: " P; echo
printf '%s\n%s' "$L" "$P" | ./xanliqlar-server --set-admin && rm -f /root/xanliqlar-app-admin.txt
