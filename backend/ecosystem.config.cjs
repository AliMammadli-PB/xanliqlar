// pm2: sirlər .env faylından oxunur (Node --env-file), pm2 mühitinə yazılmır.
module.exports = { apps: [{ name: 'xanliqlar-app', script: 'server.js', cwd: __dirname, node_args: '--env-file=.env', env: { TZ: 'Asia/Baku', NODE_ENV: 'production' } }] };
