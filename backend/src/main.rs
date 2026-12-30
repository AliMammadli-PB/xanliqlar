//! Xanlıqlar — vahid server: API + tətbiq (admin panel və APK eyni veb tətbiqi istifadə edir).
mod db;
mod gps;
mod js;
mod routes;
mod zones;

use axum::body::Body;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::Response;
use db::{err, now_ms, Db, E, R};
use js::{is_uuid_s, truthy};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

/// Uzun sorğu kanalı. Hər cihazın öz növbəsi var — eyni hesab telefonda və paneldə birlikdə açıq ola bilər:
/// "<işçi id>|<giriş>|<pəncərə>" (tətbiq/brauzer), "<işçi id>|bg|<giriş>" (APK-nın arxa fon xidməti),
/// "<işçi id>" — son zəng siqnalları: bildirişdən indicə açılan tətbiq gələn zəngi buradan götürür.
#[derive(Default)]
pub struct Peer { pub queue: Vec<Value>, pub seen: i64, pub gen: u64, pub waiting: bool, pub notify: Arc<Notify> }
impl Peer { pub fn online(&self, now: i64) -> bool { self.waiting || now - self.seen < 40000 } }

pub struct App {
    pub pool: sqlx::PgPool,
    pub public: PathBuf,
    pub releases: PathBuf,
    pub asset_v: String,
    pub turn_urls: Vec<String>,
    pub turn_secret: String,
    pub panel_key: String,
    pub say_key: String,
    pub site_api: String,
    pub http: reqwest::Client,
    pub gps: tokio::sync::Mutex<gps::Gps>,
    // ponytail: növbələr və giriş sayğacı yaddaşdadır, bir proses üçündür; server yenidən başlayanda davam edən zəngin siqnalı itir.
    pub rtc: Mutex<HashMap<String, Peer>>,
    pub logins: Mutex<HashMap<String, Vec<i64>>>,
    pub backup_tokens: Mutex<HashMap<String, i64>>,           // ehtiyat nüsxəni yükləmək üçün 5 dəqiqəlik açar
    pub call_locks: Mutex<HashMap<i64, (String, i64)>>,       // zəng mərkəzi: müştəri → (satıcı, vaxt), 10 dəqiqə
}

impl App {
    pub fn latest_release(&self) -> Value {
        std::fs::read_to_string(self.releases.join("latest.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
    }
    pub fn rtc_online(&self, id: &str) -> bool {
        let now = now_ms();
        self.rtc.lock().unwrap().iter().any(|(k, p)| k.split_once('|').is_some_and(|(u, _)| u == id) && p.online(now))
    }
    /// Real vaxt: hər uğurlu dəyişiklikdən sonra onlayn cihazlara "məlumat dəyişdi" hadisəsi gedir — onlar ekranı dərhal yeniləyir.
    fn announce(&self, path: &str, by: &Value) {
        let (now, skip) = (now_ms(), format!("{}|bg|", by.as_str().unwrap_or(""))); // müəllifin öz telefonuna "yeni sifariş" bildirişi getmir
        for (id, p) in self.rtc.lock().unwrap().iter_mut() {
            if p.online(now) && id.contains('|') && !id.starts_with(&skip) {
                p.queue.push(json!({ "type": "data", "path": &path[5..], "by": by, "at": now }));
                p.notify.notify_waiters();
            }
        }
    }
}

pub fn sha(s: &str) -> String { hex::encode(Sha256::digest(s.as_bytes())) }
pub fn random_bytes<const N: usize>() -> [u8; N] { let mut b = [0u8; N]; rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut b); b }
/// Parol: scrypt (N=16384, r=8, p=1, 32 bayt) — köhnə serverin yazdığı heşlərlə eynidir.
pub fn hash_pass(pw: &str, salt: &str) -> String {
    let mut out = [0u8; 32];
    scrypt::scrypt(pw.as_bytes(), salt.as_bytes(), &scrypt::Params::new(14, 8, 1, 32).unwrap(), &mut out).unwrap();
    hex::encode(out)
}
pub fn new_pass(pw: &str) -> (String, String) { let salt = hex::encode(random_bytes::<16>()); let hash = hash_pass(pw, &salt); (salt, hash) }

pub const PERMS: [&str; 11] = ["customers", "customers_edit", "orders", "deliver", "payments", "calls", "debts", "reports", "gps", "stock", "prices"];
/// Boss və super admin: idarəetmə bölmələri. Fərq yalnız işçi hesablarındadır (bax: routes, "işçi hüquqları").
pub fn is_admin(u: &Value) -> bool { matches!(u["role"].as_str(), Some("super" | "boss")) }
pub fn can(u: &Value, p: &str) -> bool {
    let role = u["role"].as_str().unwrap_or("");
    if role == "super" || role == "boss" { return true; }
    if !PERMS.contains(&p) { return false; }
    match u["permissions"].get(p) {
        Some(v) => truthy(v),
        None => match role {
            "seller" => ["customers", "customers_edit", "orders", "payments", "calls", "debts", "gps"].contains(&p),
            "driver" => ["customers", "deliver", "payments", "debts", "gps"].contains(&p),
            "warehouse" => p == "stock", // anbardar yalnız Anbar bölməsini görür
            _ => false,
        },
    }
}

// ── HTTP ────────────────────────────────────────────────────────────────────
type Resp = Response<Body>;
fn reply(status: u16, ctype: &str, extra: &[(&str, &str)], body: impl Into<Body>) -> Resp {
    let mut r = Response::builder().status(status).header("Content-Type", ctype);
    for (k, v) in extra { r = r.header(*k, *v); }
    r.body(body.into()).unwrap()
}

fn mime(ext: &str) -> &'static str {
    match ext {
        "html" => "text/html; charset=utf-8", "js" => "text/javascript; charset=utf-8", "css" => "text/css; charset=utf-8",
        "json" => "application/json", "svg" => "image/svg+xml", "png" => "image/png", "webp" => "image/webp", "woff2" => "font/woff2",
        "webmanifest" => "application/manifest+json", "apk" => "application/vnd.android.package-archive", _ => "application/octet-stream",
    }
}

async fn serve_file(app: &App, root: &Path, rel: &str) -> Option<Resp> {
    if rel.split(['/', '\\']).any(|s| s == "..") { return None; }
    let file = root.join(rel.trim_start_matches('/'));
    if !tokio::fs::metadata(&file).await.ok()?.is_file() { return None; }
    let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("");
    if file.file_name().and_then(|n| n.to_str()) == Some("index.html") {
        // Cloudflare .js/.css fayllarını 4 saat keşləyir → ünvana versiya əlavə olunur, HTML isə keşlənmir
        let html = tokio::fs::read_to_string(&file).await.ok()?;
        let html = regex::Regex::new(r#"((?:app\.css|js/[\w-]+\.js))""#).unwrap().replace_all(&html, format!("${{1}}?v={}\"", app.asset_v));
        return Some(reply(200, mime(ext), &[("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "SAMEORIGIN"),
            ("Referrer-Policy", "same-origin"), ("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)")], html.into_owned()));
    }
    // ponytail: fayl bütöv yaddaşa oxunur (ən böyüyü APK, bir neçə MB); çox böyük fayl gələrsə axınla göndərmək lazımdır
    let bytes = tokio::fs::read(&file).await.ok()?;
    Some(reply(200, mime(ext), &[("Cache-Control", if ext == "apk" { "public, max-age=86400" } else { "no-cache" }), ("X-Content-Type-Options", "nosniff")], bytes))
}

async fn read_body(req: Request, limit: usize) -> R<axum::body::Bytes> {
    axum::body::to_bytes(req.into_body(), limit).await.or_else(|_| err(413, "Sorğu çox böyükdür"))
}

/// APK yükləmə (super admin): PUT /api/app/release?version=1.0.1&code=2&notes=...  gövdə = APK faylı
async fn upload_release(app: &App, qs: &HashMap<String, String>, req: Request) -> R<Value> {
    let g = |k: &str| qs.get(k).cloned().unwrap_or_default();
    let (version, code) = (g("version"), g("code").parse::<i64>().unwrap_or(0));
    let ok = version.split('.').count() == 3 && version.split('.').all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    db::need(ok && code > 0, "Versiya (1.2.3) və ya kod səhvdir")?;
    let cur = app.latest_release();
    if let Some(c) = cur.get("versionCode").and_then(Value::as_i64) { db::need(code > c, &format!("Versiya kodu {c}-dən böyük olmalıdır"))?; }
    let buf = read_body(req, 150_000_000).await?;
    db::need(buf.len() > 1000 && buf.starts_with(b"PK"), "Fayl APK deyil")?;
    let name = format!("xanliqlar-{version}.apk");
    let rel = json!({ "version": version, "versionCode": code, "apkUrl": format!("releases/{name}"), "notes": g("notes"), "mandatory": g("mandatory") == "1", "publishedAt": db::now_iso() });
    let io = |e: std::io::Error| { eprintln!("buraxılış yazılmadı: {e}"); E { status: 500, msg: "Server xətası".into() } };
    tokio::fs::create_dir_all(&app.releases).await.map_err(io)?;
    tokio::fs::write(app.releases.join(&name), &buf).await.map_err(io)?;
    tokio::fs::write(app.releases.join("latest.json"), serde_json::to_string_pretty(&rel).unwrap()).await.map_err(io)?;
    Ok(rel)
}

/// Təkrarın qarşısı: cihaz hər əməliyyata unikal X-Op-Id verir. Qeyd, dəyişiklik və saxlanan cavab EYNİ tranzaksiyadadır:
/// server yarıda dayansa hər şey geri qayıdır (yarımçıq dəyişiklik və "ilişmiş" əməliyyat qalmır), cihaz sonra yenidən göndərir.
/// Eyni əməliyyat paralel iki dəfə gəlsə ikincisi birincinin bitməsini gözləyir və onun cavabını alır.
enum Done { Out(Value), Replay(Value) }
async fn op_run(app: &Arc<App>, op: &str, name: &str, c: &routes::Ctx) -> R<Done> {
    let staff = c.u["id"].as_str().unwrap_or("");
    let mut db = Db::Tx(app.pool.begin().await?);
    if db.row("INSERT INTO ops (id, staff_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING RETURNING id", p![op, staff]).await?.is_none() {
        let old = db.row("SELECT staff_id, response FROM ops WHERE id = $1::uuid", p![op]).await?;
        drop(db);
        let Some(old) = old.filter(|o| truthy(&o["response"])) else { return err(503, "Əməliyyat icra olunur — bir az sonra"); };
        if old["staff_id"].as_str() != Some(staff) { return err(403, "Əməliyyat başqa hesaba aiddir"); }
        return Ok(Done::Replay(old["response"].clone()));
    }
    let out = routes::route(app, name, c, &mut db).await?; // xəta → tranzaksiya geri qaytarılır (db atılır)
    let out = if out.is_null() { json!({}) } else { out };
    db.exec("UPDATE ops SET response = $2::jsonb WHERE id = $1::uuid", p![op, out.to_string()]).await?;
    db.commit().await?;
    Ok(Done::Out(out))
}

async fn serve(app: &Arc<App>, addr: SocketAddr, req: Request) -> R<Resp> {
    let method = req.method().as_str().to_string();
    let path = percent_encoding::percent_decode_str(req.uri().path()).decode_utf8_lossy().into_owned();
    if !path.starts_with("/api/") {
        if method != "GET" && method != "HEAD" { return err(405, "Method not allowed"); }
        if let Some(rel) = path.strip_prefix("/releases/") { if let Some(r) = serve_file(app, &app.releases, rel).await { return Ok(r); } }
        return match serve_file(app, &app.public, if path == "/" { "index.html" } else { &path[1..] }).await { Some(r) => Ok(r), None => err(404, "Tapılmadı") };
    }
    let mut qs = HashMap::new();
    for (k, v) in form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()) { qs.entry(k.into_owned()).or_insert(v.into_owned()); }
    let (auth, real_ip, op_id) = {
        let head = |k: &str| req.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        (head("authorization"), head("x-real-ip"), head("x-op-id"))
    };
    let token = auth.strip_prefix("Bearer ").unwrap_or(&auth).to_string();
    // Saytın admin paneli (Node, eyni server) müştəriləri bu açarla oxuyur və yazır; yalnız müştəri və zəng icazəsi var.
    let panel = app.panel_key.len() >= 32 && real_ip.is_empty() && sha(&token) == sha(&app.panel_key);
    // Masaüstü səsli mesaj pəncərəsi: bu açar yalnız işçi adlarını görür və səsli mesaj göndərir.
    let say = app.say_key.len() >= 32 && sha(&token) == sha(&app.say_key);
    let u = if say { json!({ "id": "00000000-0000-0000-0000-000000000000", "name": "Masaüstü", "role": "say", "permissions": {} }) }
    else if panel { json!({ "id": "00000000-0000-0000-0000-000000000000", "name": "Sayt paneli", "role": "panel", "permissions": { "customers": true, "customers_edit": true, "calls": true } }) }
    else if token.is_empty() { Value::Null } else {
        Db::Pool(app.pool.clone()).row("SELECT s.* FROM sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token_hash = $1 AND x.expires_at > now() AND s.active", p![sha(&token)]).await?.unwrap_or(Value::Null)
    };
    let ip = Some(real_ip).filter(|s| !s.is_empty()).unwrap_or_else(|| addr.ip().to_string());
    let op = Some(op_id).filter(|h| method != "GET" && !u.is_null() && is_uuid_s(h));
    let mut c = routes::Ctx { u, token, qs, ip, body: json!({}), id: String::new() };

    // Ehtiyat nüsxə: baza (pg_dump) + saytın panel məlumatı, tar.gz. Açarı admin "POST /api/backup" ilə alır (5 dəq).
    if path == "/api/backup/file" && method == "GET" {
        let t = c.qs.get("t").cloned().unwrap_or_default();
        let ok = { let mut m = app.backup_tokens.lock().unwrap(); m.retain(|_, until| *until > now_ms()); t.len() == 64 && m.contains_key(&t) };
        if !ok { return err(403, "Keçidin vaxtı bitib. Yenidən basın."); }
        let site = std::env::var("SITE_DATA").ok().filter(|s| !s.is_empty()).unwrap_or("/var/www/xanliqlar/data".into());
        let out = tokio::task::spawn_blocking(move || std::process::Command::new("sh").arg("-c")
            .arg(r#"set -e; d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; pg_dump -Fc --no-owner "$DATABASE_URL" > "$d/xanliqlar-baza.dump"; if [ -d "$SITE_DATA" ]; then cp -r "$SITE_DATA" "$d/sayt-melumati"; fi; tar -czf - -C "$d" ."#)
            .env("SITE_DATA", site).output()).await.map_err(|_| E { status: 500, msg: "Server xətası".into() })?.map_err(|_| E { status: 500, msg: "Server xətası".into() })?;
        if !out.status.success() { eprintln!("backup: {}", String::from_utf8_lossy(&out.stderr)); return err(500, "Ehtiyat nüsxə alınmadı"); }
        let name = format!("attachment; filename=\"xanliqlar-ehtiyat-{}.tar.gz\"", crate::db::today_baku());
        return Ok(reply(200, "application/gzip", &[("Content-Disposition", &name), ("Cache-Control", "no-store")], out.stdout));
    }
    let out = if path == "/api/app/release" && method == "PUT" {
        if c.u.is_null() { return err(401, "Giriş tələb olunur"); }
        if !is_admin(&c.u) { return err(403, "İcazə yoxdur"); }
        upload_release(app, &c.qs, req).await?
    } else {
        let Some((name, perm, id)) = routes::find(&method, &path) else { return err(404, "Tapılmadı"); };
        if perm != routes::Perm::Open {
            if c.u.is_null() { return err(401, "Giriş tələb olunur"); }
            if say && perm != routes::Perm::Say { return err(403, "İcazə yoxdur"); }
            let ok = match perm { routes::Perm::Admin => is_admin(&c.u), routes::Perm::Panel => panel, routes::Perm::Say => is_admin(&c.u) || say, routes::Perm::Any(ps) => ps.iter().any(|p| can(&c.u, p)), _ => true };
            if !ok { return err(403, "İcazə yoxdur"); }
        }
        c.id = id;
        let before = if method == "GET" { Value::Null } else { routes::snapshot(app, name, &c.id).await };
        if method != "GET" {
            let raw = read_body(req, 1_000_000).await?;
            if !raw.is_empty() { c.body = serde_json::from_slice(&raw).ok().filter(|v: &Value| v.is_object() || v.is_array()).ok_or(E { status: 400, msg: "JSON səhvdir".into() })?; }
        }
        let out = match &op {
            Some(op) => match op_run(app, op, name, &c).await? {
                Done::Replay(r) => return Ok(reply(200, "application/json", &[("Cache-Control", "no-store"), ("X-Replayed", "1")], r.to_string())),
                Done::Out(v) => v,
            },
            // Sifariş yaratma və çatdırma bir neçə addımdır → öz tranzaksiyasında
            None if matches!(name, "POST /api/orders" | "POST /api/orders/:id/complete" | "PUT /api/orders/:id" | "DELETE /api/orders/:id" | "POST /api/customers/:id/merge" | "POST /api/customers/:id/deposit-refund") => {
                let mut db = Db::Tx(app.pool.begin().await?);
                let v = routes::route(app, name, &c, &mut db).await?;
                db.commit().await?;
                v
            }
            None => routes::route(app, name, &c, &mut Db::Pool(app.pool.clone())).await?,
        };
        if method != "GET" && !["/api/rtc/", "/api/login", "/api/logout", "/api/panel/session", "/api/panel/login"].iter().any(|p| path.starts_with(p)) {
            app.announce(&path, &c.u["id"]);
            routes::audit(app, name, &c, before).await;
        }
        out
    };
    if let Some(csv) = out.get("csv").and_then(Value::as_str) {
        return Ok(reply(200, "text/csv; charset=utf-8", &[("Content-Disposition", "attachment; filename=\"hesabat.csv\"")], csv.to_string()));
    }
    Ok(reply(200, "application/json", &[("Cache-Control", "no-store")], if out.is_null() { "{}".to_string() } else { out.to_string() }))
}

async fn handle(State(app): State<Arc<App>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    let line = format!("{} {}", req.method(), req.uri());
    match serve(&app, addr, req).await {
        Ok(r) => r,
        Err(e) => { if e.status == 500 { eprintln!("500 {line}"); } reply(e.status, "application/json", &[], json!({ "error": e.msg }).to_string()) }
    }
}

/// .env faylı (iş qovluğunda): sirlər burada saxlanır, mühitdə artıq olan dəyər üstündür.
fn load_env() {
    for line in std::fs::read_to_string(".env").unwrap_or_default().lines() {
        let line = line.trim();
        if line.starts_with('#') { continue; }
        if let Some((k, v)) = line.split_once('=') {
            let v = v.trim();
            let v = v.strip_prefix('"').and_then(|x| x.strip_suffix('"')).or_else(|| v.strip_prefix('\'').and_then(|x| x.strip_suffix('\''))).unwrap_or(v);
            if std::env::var_os(k.trim()).is_none() { std::env::set_var(k.trim(), v); }
        }
    }
}

fn main() {
    load_env(); // başqa iplər başlamazdan əvvəl
    tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap().block_on(async {
        if let Err(e) = run().await { eprintln!("{e}"); std::process::exit(1); }
    });
}

async fn run() -> Result<(), String> {
    let env = |k: &str| std::env::var(k).unwrap_or_default();
    let opts = sqlx::postgres::PgConnectOptions::from_str(&env("DATABASE_URL")).map_err(|_| "DATABASE_URL səhvdir və ya verilməyib")?;
    // "Bu gün" Bakı vaxtı ilə hesablanır (current_date, paid_at::date)
    let pool = sqlx::postgres::PgPoolOptions::new().max_connections(10)
        .after_connect(|conn, _| Box::pin(async move { sqlx::Executor::execute(conn, "SET TIME ZONE 'Asia/Baku'").await.map(|_| ()) }))
        .connect_lazy_with(opts);
    let args: Vec<String> = std::env::args().collect();
    if args.len() > 1 { return routes::cli(&pool, &args).await; }

    if let Err(e) = sqlx::raw_sql("CREATE TABLE IF NOT EXISTS ops (id uuid PRIMARY KEY, staff_id uuid NOT NULL, response jsonb, at timestamptz NOT NULL DEFAULT now());
        DELETE FROM ops WHERE at < now() - interval '45 days' OR response IS NULL").execute(&pool).await { eprintln!("ops miqrasiyası: {e}"); }

    let dir = std::env::current_dir().map_err(|e| e.to_string())?;
    let public = dir.join("public");
    let mtime = |p: PathBuf| p.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
    let mut asset_v = mtime(public.join("app.css"));
    for f in std::fs::read_dir(public.join("js")).map_err(|e| format!("public/js oxunmadı: {e}"))?.flatten() { asset_v = asset_v.max(mtime(f.path())); }
    let wialon = Some(env("WIALON_API_URL")).filter(|s| !s.is_empty()).unwrap_or("https://hst-api.wialon.com".into());
    let app = Arc::new(App {
        pool, releases: dir.join("releases"), public, asset_v: asset_v.to_string(),
        turn_urls: env("TURN_URLS").split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(), turn_secret: env("TURN_SECRET"), panel_key: env("PANEL_KEY"), say_key: env("SAY_KEY"),
        site_api: Some(env("SITE_API")).filter(|s| !s.is_empty()).unwrap_or("http://127.0.0.1:3040/api/admin".into()), http: reqwest::Client::new(),
        gps: tokio::sync::Mutex::new(gps::Gps::new(wialon, env("WIALON_TOKEN"))),
        rtc: Mutex::default(), logins: Mutex::default(), backup_tokens: Mutex::default(), call_locks: Mutex::default(),
    });
    tokio::spawn(routes::background(app.clone()));
    let port: u16 = env("PORT").parse().unwrap_or(3045);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.map_err(|e| format!("port {port}: {e}"))?;
    println!("xanliqlar-app :{port}");
    axum::serve(listener, axum::Router::new().fallback(handle).with_state(app).into_make_service_with_connect_info::<SocketAddr>()).await.map_err(|e| e.to_string())
}
