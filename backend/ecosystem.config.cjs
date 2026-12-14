// pm2: server tək icra faylıdır (Rust). Sirləri özü iş qovluğundakı .env faylından oxuyur, pm2 mühitinə yazılmır.
module.exports = { apps: [{ name: 'xanliqlar-app', script: './xanliqlar-server', interpreter: 'none', cwd: __dirname }] };
