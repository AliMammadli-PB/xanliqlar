#!/bin/bash
# Serveri yığır: heç bir kitabxanadan asılı olmayan tək fayl (statik, musl) — VPS-də kompilyator lazım deyil.
# Tələb: rustup + `rustup target add x86_64-unknown-linux-musl`, gcc. Nəticə: backend/xanliqlar-server
set -e
cd "$(dirname "$0")"
export CC_x86_64_unknown_linux_musl=gcc CFLAGS_x86_64_unknown_linux_musl="-U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 -fno-stack-protector"
cargo test --quiet
cargo build --release --target x86_64-unknown-linux-musl
cp target/x86_64-unknown-linux-musl/release/xanliqlar-server .
ls -la xanliqlar-server
