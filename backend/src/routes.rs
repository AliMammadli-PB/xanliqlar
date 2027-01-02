//! Marşrutlar. Hər biri köhnə (Node.js) serverdəki ilə eyni sorğunu qəbul edir və eyni cavabı qaytarır.
use crate::db::{err, need, now_ms, Db, E, P, R};
use crate::js::*;
use crate::p;
use crate::{can, is_admin, hash_pass, new_pass, random_bytes, sha, App, PERMS};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::Arc;

pub struct Ctx { pub u: Value, pub token: String, pub qs: HashMap<String, String>, pub ip: String, pub body: Value, pub id: String }
impl Ctx { fn q(&self, k: &str) -> &str { self.qs.get(k).map(String::as_str).unwrap_or("") } }

/// Open = açıq, Auth = istənilən giriş etmiş, Admin = super, Any = icazələrdən biri kifayətdir.
#[derive(Clone, Copy, PartialEq)]
pub enum Perm { Open, Auth, Admin, Panel, Say, Any(&'static [&'static str]) }
use Perm::*;
const OD: Perm = Any(&["orders", "deliver"]);
const ROUTES: &[(&str, Perm)] = &[
    ("POST /api/login", Open), ("POST /api/logout", Auth), ("GET /api/bootstrap", Auth),
    ("GET /api/customers", Any(&["customers"])), ("GET /api/customers/:id", Any(&["customers"])), ("POST /api/customers", Any(&["customers_edit"])),
    ("PUT /api/customers/:id", Any(&["customers_edit"])), ("DELETE /api/customers/:id", Any(&["customers_edit"])), ("GET /api/sync", Auth), ("GET /api/panel/customers", Panel), ("POST /api/panel/followups", Panel), ("POST /api/panel/session", Panel), ("POST /api/panel/login", Panel), ("GET /api/panel/staff/:id", Panel),
    ("GET /api/orders", OD), ("GET /api/orders/:id", OD), ("POST /api/orders", Any(&["orders"])), ("PUT /api/orders/:id", OD), ("DELETE /api/orders/:id", Any(&["orders"])), ("POST /api/orders/:id/complete", OD),
    ("POST /api/payments", Any(&["payments"])), ("GET /api/debts", Any(&["debts"])), ("GET /api/cash", Auth), ("POST /api/expenses", Auth), ("PUT /api/expenses/:id", Admin), ("GET /api/stock", Any(&["stock"])), ("POST /api/stock", Any(&["stock"])), ("DELETE /api/stock/:id", Admin), ("DELETE /api/expenses/:id", Admin), ("GET /api/expenses/:id/photo", Auth), ("GET /api/receipts", Admin), ("POST /api/expense-templates", Auth), ("DELETE /api/expense-templates/:id", Auth),
    ("GET /api/site/customers", Any(&["calls"])), ("POST /api/site/followup/:id", Any(&["calls"])), ("GET /api/site/content", Admin), ("POST /api/site/content", Admin),
    ("GET /api/calls/next", Any(&["calls"])), ("POST /api/calls", Any(&["calls"])), ("GET /api/dashboard", Any(&["reports"])), ("GET /api/reports", Any(&["reports"])),
    ("GET /api/gps", Any(&["gps"])), ("GET /api/gps/day", Any(&["gps"])),
    ("GET /api/rtc/poll", Auth), ("POST /api/rtc/signal", Auth), ("GET /api/rtc/ice", Auth), ("GET /api/rtc/peers", Auth), ("GET /api/notifications", Auth),
    ("GET /api/staff", Admin), ("POST /api/say", Say), ("GET /api/say/staff", Say), ("POST /api/staff", Admin), ("PUT /api/staff/:id", Admin), ("DELETE /api/staff/:id", Admin), ("POST /api/zones", Admin), ("PUT /api/zones/:id", Admin),
    ("GET /api/audit", Admin), ("POST /api/backup", Admin), ("POST /api/customers/:id/deposit-refund", Any(&["payments"])), ("GET /api/customers-map", Any(&["customers"])), ("GET /api/customers-dupes", Admin), ("POST /api/customers/:id/merge", Admin),
    ("GET /api/due", Any(&["calls", "orders"])), ("GET /api/dayend", Auth), ("GET /api/orders/:id/photo", OD), ("POST /api/orders/:id/photo", OD),
    ("POST /api/panel/requests", Panel), ("GET /api/requests", Any(&["orders"])), ("PUT /api/requests/:id", Any(&["orders"])),
    ("POST /api/products", Admin), ("PUT /api/products/:id", Admin), ("PUT /api/settings", Admin), ("GET /api/app/version", Open),
];

/// Metod və ünvana uyğun marşrut: (ad, icazə, :id dəyəri).
pub fn find(method: &str, path: &str) -> Option<(&'static str, Perm, String)> {
    let segs: Vec<&str> = path.split('/').collect();
    ROUTES.iter().find_map(|(name, perm)| {
        let (m, pat) = name.split_once(' ')?;
        let pats: Vec<&str> = pat.split('/').collect();
        if m != method || pats.len() != segs.len() { return None; }
        let mut id = String::new();
        for (p, s) in pats.iter().zip(&segs) {
            if *p == ":id" { if s.is_empty() { return None; } id = s.to_string(); } else if p != s { return None; }
        }
        Some((*name, *perm, id))
    })
}

/// Dəyər → sorğu parametri (null → NULL).
fn s(v: &Value) -> P {
    match v { Value::Null => None, Value::String(x) => Some(x.clone()), Value::Number(n) => Some(fmt(n.as_f64().unwrap_or(f64::NAN))), o => Some(o.to_string()) }
}
/// `x || d` ədədlər üçün.
fn or(f: f64, d: f64) -> f64 { if f.is_nan() || f == 0.0 { d } else { f } }
fn obj(pairs: Vec<(&str, Value)>) -> Value { Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect()) }
fn merge(base: Option<Value>, extra: Vec<(&str, Value)>) -> Value {
    let mut m = match base { Some(Value::Object(m)) => m, _ => Map::new() };
    for (k, v) in extra { m.insert(k.to_string(), v); }
    Value::Object(m)
}

fn user_out(u: &Value) -> Value {
    let perms: Map<String, Value> = PERMS.iter().chain(&["admin"]).map(|p| (p.to_string(), json!(can(u, p)))).collect();
    json!({ "id": u["id"], "name": u["name"], "login": u["login"], "role": u["role"], "work_hours": u["work_hours"], "zone_id": u["zone_id"], "zone_ids": u["zone_ids"], "perms": perms })
}
/// Zona süzgəci (siyahılarda). Nəticə int[] sabitidir: "{1}".
fn zone_scope(asked: &str) -> P { if asked.is_empty() { None } else { Some(format!("{{{}}}", fmt(num_s(asked)))) } }
/// Sürücü müştəri və borc siyahılarında yalnız ona təyin olunmuş sifarişlərin müştərilərini görür
/// (ləğv olunmamış, son 30 gündən bu yana). `n` — sürücü id-sinin parametr nömrəsi; başqa rollarda parametr NULL olur.
const INCOMPLETE: &str = "(COALESCE(c.phone, '') = '' OR COALESCE(c.address, '') = '' OR c.zone_id IS NULL OR COALESCE(c.address_url, '') = '')";
/// Daimi sifariş: hər N gündə M ədəd (açar göndərilməyibsə toxunulmur; boş/0 — söndürülür).
async fn set_repeat(db: &mut Db, b: &Value, id: P) -> R<()> {
    if b.get("repeat_days").is_none() { return Ok(()); }
    let (d, q) = (parse_int(at(b, "repeat_days")).filter(|x| *x > 0), parse_int(at(b, "repeat_qty")).filter(|x| *x > 0));
    need(d.is_none_or(|x| x <= 90) && q.is_none_or(|x| x <= 50), "Daimi sifariş: gün 1–90, say 1–50")?;
    let on = d.is_some();
    db.exec("UPDATE customers SET repeat_days = $1::int, repeat_qty = $2::int WHERE id = $3::bigint", p![d.map(|x| x.to_string()), on.then(|| q.unwrap_or(1).to_string()), id]).await?;
    Ok(())
}
fn mine(n: u8) -> String {
    format!("(${n}::uuid IS NULL OR EXISTS (SELECT 1 FROM orders mo WHERE mo.customer_id = c.id AND mo.driver_id = ${n}::uuid AND mo.status <> 'cancelled' AND mo.plan_date >= current_date - 30))")
}
fn driver_scope(u: &Value) -> P { s(&u["id"]).filter(|_| u["role"] == "driver") }
const PRICES: &str = "(SELECT jsonb_object_agg(product_id, price) FROM customer_prices WHERE customer_id = c.id) AS prices";
/// Telefon(lar): vergüllə ayrılmış nömrələr +994XXXXXXXXX şəklinə salınır ("77 123 45 67", "077…", "99477…" → "+99477…").
// ponytail: bir neçə nömrə bir sütunda vergüllə saxlanır; nömrə üzrə hesabat lazım olsa ayrıca cədvəl
pub fn norm_phone(raw: &str) -> String {
    raw.split([',', ';', '/', '\n']).filter_map(|part| {
        let d: String = part.chars().filter(char::is_ascii_digit).collect();
        match (d.len(), d.as_str()) {
            (0, _) => None,
            (12, x) if x.starts_with("994") => Some(format!("+{x}")),
            (10, x) if x.starts_with('0') => Some(format!("+994{}", &x[1..])),
            (9, x) => Some(format!("+994{x}")),
            (_, x) => Some(format!("{}{x}", if part.contains('+') { "+" } else { "" })),
        }
    }).collect::<Vec<_>>().join(", ")
}
/// Əlavə nömrələrin adları: {rəqəmlər: ad}. Yalnız `phone`-da olan nömrələr saxlanır. Açar yoxdursa None (köhnə versiyanın sorğusu mövcudu saxlayır).
fn phone_names(b: &Value, phone: &str) -> P {
    let digits = |x: &str| x.chars().filter(char::is_ascii_digit).collect::<String>();
    let have: Vec<String> = phone.split(',').map(digits).collect();
    let out: Map<String, Value> = b.get("phone_names")?.as_object()?.iter().filter_map(|(k, v)| {
        let (k, v) = (digits(&norm_phone(k)), trimmed(v).chars().take(80).collect::<String>());
        (!v.is_empty() && have.contains(&k)).then(|| (k, json!(v)))
    }).collect();
    Some(Value::Object(out).to_string())
}
/// Müştərinin adı və ya əlavə nömrəsinin adı axtarışa uyğundur ($2 — %mətn%).
const NAME_HIT: &str = "(c.name ILIKE $2 OR EXISTS (SELECT 1 FROM jsonb_each_text(c.phone_names) pn WHERE pn.value ILIKE $2))";
/// Axtarış mətni nömrədirsə ölkə kodu və baş sıfır atılır ki, "050…", "+99450…" və "50…" eyni nömrəni tapsın.
fn phone_like(q: &str) -> String {
    let d: String = q.chars().filter(char::is_ascii_digit).collect();
    if d.len() < 3 || !q.chars().all(|c| c.is_ascii_digit() || " +-()".contains(c)) { return format!("%{q}%"); }
    let core = if d.len() > 9 && d.starts_with("994") { &d[3..] } else { d.strip_prefix('0').unwrap_or(&d) };
    format!("%{core}%")
}
/// Yapışdırılan mətndən keçid ("Waze ilə get: https://waze.com/ul/…" → yalnız keçid).
fn first_url(raw: &str) -> String {
    raw.find("http").map(|i| raw[i..].split_whitespace().next().unwrap_or("").to_string()).unwrap_or_else(|| raw.trim().to_string())
}
/// Sifarişin sətirləri: məhsul, say, qiymət. Qiymət sırası: adminin bu sifarişdə yazdığı → sifarişdə artıq olan (keep) →
/// müştərinin xüsusi qiyməti → məhsulun qiyməti. Adminin yazdığı qiymət müştəri üçün yadda qalır (standartla eynidirsə xüsusi qiymət silinir).
async fn order_lines(db: &mut Db, items: &[Value], keep: &Value, cust: P, admin: bool) -> R<(f64, Vec<(P, i64, P)>)> {
    let prods = db.rows("SELECT p.id, p.price, cp.price AS special FROM products p
                         LEFT JOIN customer_prices cp ON cp.product_id = p.id AND cp.customer_id = $1::bigint WHERE p.active", p![cust.clone()]).await?;
    let (mut total, mut lines) = (0.0, vec![]);
    for it in items {
        let (pid, qty) = (num(at(it, "product_id")), parse_int(at(it, "qty")).unwrap_or(0));
        let prod = prods.iter().find(|p| p["id"].as_f64() == Some(pid));
        let asked = it.get("unit_price").filter(|v| admin && !v.is_null()).map(money);
        let old = keep.as_array().and_then(|a| a.iter().find(|i| i["product_id"].as_f64() == Some(pid))).map(|i| num(&i["unit_price"]));
        let price = asked.or(old).or_else(|| prod.map(|p| if p["special"].is_null() { num(&p["price"]) } else { num(&p["special"]) }));
        let Some(price) = price.filter(|x| qty > 0 && qty < 1000 && *x >= 0.0 && *x < 100000.0) else { return err(400, "Məhsul, say və ya qiymət səhvdir"); };
        if let (Some(_), Some(p)) = (asked, prod) {
            if (price - num(&p["price"])).abs() < 0.005 { db.exec("DELETE FROM customer_prices WHERE customer_id = $1::bigint AND product_id = $2::int", p![cust.clone(), fmt(pid)]).await?; }
            else { db.exec("INSERT INTO customer_prices (customer_id, product_id, price) VALUES ($1::bigint,$2::int,$3::numeric)
                            ON CONFLICT (customer_id, product_id) DO UPDATE SET price = EXCLUDED.price", p![cust.clone(), fmt(pid), format!("{price:.2}")]).await?; }
        }
        total += price * qty as f64;
        lines.push((Some(fmt(pid)), qty, Some(format!("{price:.2}"))));
    }
    Ok((total, lines))
}
/// Çatdırılmış sifarişin təsirini geri qaytarır: bu sifarişə yazılmış ödəniş silinir, bidon sayı əvvəlki halına qayıdır.
async fn undo_complete(db: &mut Db, o: &Value) -> R<()> {
    let n = db.row("SELECT COALESCE(sum(i.qty), 0)::int AS n FROM order_items i JOIN products p ON p.id = i.product_id
                    WHERE i.order_id = $1::bigint AND p.is_canister", p![s(&o["id"])]).await?.map(|r| num(&r["n"])).unwrap_or(0.0);
    db.exec("UPDATE customers SET canister_count = GREATEST(0, canister_count - COALESCE($4::int, $1::int - COALESCE($2::int, $1::int))), updated_at = now() WHERE id = $3::bigint",
        p![n, s(&o["returned"]), s(&o["customer_id"]), s(&o["bidon_delta"])]).await?;
    db.exec("UPDATE customers SET deposit_count = GREATEST(0, deposit_count - $1::int) WHERE id = $2::bigint", p![s(&o["deposit"]).unwrap_or("0".into()), s(&o["customer_id"])]).await?;
    db.exec("DELETE FROM payments WHERE order_id = $1::bigint", p![s(&o["id"])]).await?;
    Ok(())
}
async fn settings(db: &mut Db) -> R<Value> {
    Ok(Value::Object(db.rows("SELECT key, value FROM settings", p![]).await?.into_iter().map(|r| (text(&r["key"]), r["value"].clone())).collect()))
}
/// Xəritə keçidindən koordinat: Waze (ul/h + geohash), Google (@lat,lng) və ya ll= / q= parametri.
pub fn coords(url: &str) -> Option<(f64, f64)> {
    let u = url.replace("%2C", ",").replace("%2c", ",");
    if let Some(i) = u.find("waze.com/ul/h") {
        let h: String = u[i + 13..].chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
        if h.len() >= 5 { return geohash(&h.to_lowercase()); }
    }
    let re = regex::Regex::new(r"(?:@|[?&](?:ll|q|query|destination|center)=)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)").unwrap();
    let c = re.captures(&u)?;
    let (lat, lng): (f64, f64) = (c[1].parse().ok()?, c[2].parse().ok()?);
    ((-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lng)).then_some((lat, lng))
}
fn geohash(h: &str) -> Option<(f64, f64)> {
    const B: &str = "0123456789bcdefghjkmnpqrstuvwxyz";
    let (mut lat, mut lng, mut even) = ((-90.0f64, 90.0f64), (-180.0f64, 180.0f64), true);
    for ch in h.chars() {
        let v = B.find(ch)?;
        for bit in (0..5).rev() {
            let r = if even { &mut lng } else { &mut lat };
            let mid = (r.0 + r.1) / 2.0;
            if (v >> bit) & 1 == 1 { r.0 = mid } else { r.1 = mid }
            even = !even;
        }
    }
    Some(((lat.0 + lat.1) / 2.0, (lng.0 + lng.1) / 2.0))
}
async fn refresh_coords(db: &mut Db, id: P) -> R<()> {
    let url = db.row("SELECT COALESCE(address_url, '') AS u FROM customers WHERE id = $1::bigint", p![id.clone()]).await?.map(|r| text(&r["u"])).unwrap_or_default();
    let ll = coords(&url);
    db.exec("UPDATE customers SET lat = $1::float8, lng = $2::float8 WHERE id = $3::bigint", p![ll.map(|x| x.0.to_string()), ll.map(|x| x.1.to_string()), id]).await?;
    Ok(())
}
/// Koordinatı hələ hesablanmamış müştərilər (ilk açılışda bir dəfə ~2000 sətir).
pub async fn backfill_coords(db: &mut Db) -> R<usize> {
    let rows = db.rows("SELECT id FROM customers WHERE lat IS NULL AND address_url ~ '(waze\\.com/ul/h|@-?[0-9]|[?&](ll|q|query|destination|center)=)'", p![]).await?;
    for r in &rows { refresh_coords(db, s(&r["id"])).await?; }
    Ok(rows.len())
}
/// Zona: koordinat varsa ən yaxın (3 km içində) 7 zonalı müştərinin çoxluğu (ən azı 3), yoxdursa ünvandakı açar sözlər.
async fn detect_zone(db: &mut Db, address: &str, url: &str) -> R<Option<i64>> {
    if let Some((lat, lng)) = coords(url) {
        let near = db.row("SELECT zone_id, count(*)::int AS n FROM (SELECT zone_id FROM customers
                WHERE active AND lat IS NOT NULL AND zone_id IN (SELECT id FROM zones WHERE active)
                  AND (lat - $1::float8)^2 + ((lng - $2::float8) * 0.76)^2 < 0.0009
                ORDER BY (lat - $1::float8)^2 + ((lng - $2::float8) * 0.76)^2 LIMIT 7) x GROUP BY 1 ORDER BY 2 DESC LIMIT 1", p![lat.to_string(), lng.to_string()]).await?;
        if let Some(z) = near.filter(|r| num(&r["n"]) >= 3.0) { return Ok(z["zone_id"].as_i64()); }
    }
    let zones: Vec<(i64, String)> = db.rows("SELECT id, name FROM zones WHERE active", p![]).await?.iter().map(|z| (z["id"].as_i64().unwrap_or(0), text(&z["name"]))).collect();
    Ok(crate::zones::match_zone(address, &zones))
}
async fn body_zone(db: &mut Db, b: &Value, address: &str, url: &str) -> R<P> {
    Ok(if truthy(at(b, "zone_id")) { Some(fmt(num(at(b, "zone_id")))) } else { detect_zone(db, address, url).await?.map(|z| z.to_string()) })
}

const ORDER_SELECT: &str = "
  SELECT o.id, o.customer_id, o.driver_id, o.zone_id, o.plan_date, o.status, o.total_amount, o.note, o.completed_at, o.pickup, o.returned,
    o.deposit, o.deposit_amount, c.name AS customer_name, c.phone, c.phone_names, COALESCE(o.address, c.address) AS address, CASE WHEN o.address IS NULL THEN c.address_url ELSE o.address_url END AS address_url, c.canister_count, b.debt, s.name AS driver_name,
    (SELECT json_agg(json_build_object('product_id', i.product_id, 'name', p.name, 'qty', i.qty, 'unit_price', i.unit_price, 'is_canister', p.is_canister))
       FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id) AS items,
    (SELECT COALESCE(sum(amount), 0) FROM payments WHERE order_id = o.id) AS paid,
    EXISTS (SELECT 1 FROM order_photos ph WHERE ph.order_id = o.id) AS has_photo, c.lat, c.lng,
    (SELECT string_agg(DISTINCT st.name, ', ') FROM payments pp JOIN staff st ON st.id = pp.collected_by WHERE pp.order_id = o.id) AS paid_by
  FROM orders o JOIN customers c ON c.id = o.customer_id
  JOIN customer_balance b ON b.customer_id = c.id LEFT JOIN staff s ON s.id = o.driver_id";

/// Əlavə ünvanlar: [{address, address_url, zone_id}]. Boş ünvan atılır, zona ünvandan tapılır. Açar yoxdursa None (köhnə sorğu mövcudu saxlayır).
async fn extra_addrs(db: &mut Db, b: &Value) -> R<P> {
    let Some(list) = b.get("addresses").and_then(Value::as_array) else { return Ok(None); };
    let mut out = vec![];
    for a in list.iter().take(10) {
        let address = trimmed(at(a, "address"));
        if address.is_empty() { continue; }
        let url = first_url(&text(at(a, "address_url")));
        let zone = detect_zone(db, &address, &url).await?;
        out.push(json!({ "address": address, "address_url": url, "zone_id": zone }));
    }
    Ok(Some(Value::Array(out).to_string()))
}

struct Customer { name: String, phone: String, address: String, address_url: String, note: String, canisters: i64 }
fn customer_fields(b: &Value) -> R<Customer> {
    let name = trimmed(at(b, "name"));
    need(!name.is_empty(), "Ad boş ola bilməz")?;
    Ok(Customer { name, phone: norm_phone(&text(at(b, "phone"))), address: trimmed(at(b, "address")),
        address_url: first_url(&text(at(b, "address_url"))), note: trimmed(at(b, "note")), canisters: parse_int(at(b, "canister_count")).unwrap_or(0).max(0) })
}

struct Staff { name: String, login: String, role: String, perms: String, phone: P, zone: P, zones: String, unit: P, active: bool, hours: P }
/// İş vaxtı "07:00-18:00" (boş — həmişə). Bu vaxtdan kənarda telefon bildirişləri səssiz gəlir.
fn work_hours(v: &Value) -> R<P> {
    let Some(h) = opt_text(v) else { return Ok(None) };
    let hm = |x: &str| x.len() == 5 && x.as_bytes()[2] == b':' && x[..2].parse::<u8>().is_ok_and(|a| a < 24) && x[3..].parse::<u8>().is_ok_and(|b| b < 60);
    need(h.split_once('-').is_some_and(|(a, b)| hm(a) && hm(b) && a != b), "İş vaxtı səhvdir (məs. 07:00-18:00)")?;
    Ok(Some(h))
}
fn staff_fields(b: &Value) -> R<Staff> {
    let perms: Map<String, Value> = at(b, "permissions").as_object().map(|o| o.iter().filter(|(k, _)| PERMS.contains(&k.as_str())).map(|(k, v)| (k.clone(), json!(truthy(v)))).collect()).unwrap_or_default();
    // zone_ids — sürücünün işlədiyi zonalar; zone_id (birincisi) köhnə tətbiqlər üçün saxlanır
    let mut zones: Vec<i64> = at(b, "zone_ids").as_array().map(|a| a.iter().map(num).filter(|z| *z >= 1.0).map(|z| z as i64).collect()).unwrap_or_default();
    if zones.is_empty() && num(at(b, "zone_id")) >= 1.0 { zones.push(num(at(b, "zone_id")) as i64); }
    zones.dedup();
    let f = Staff { name: trimmed(at(b, "name")), login: trimmed(at(b, "login")), role: at(b, "role").as_str().unwrap_or("").to_string(), perms: Value::Object(perms).to_string(),
        phone: Some(norm_phone(&text(at(b, "phone")))).filter(|x| !x.is_empty()), zone: zones.first().map(|z| z.to_string()),
        zones: format!("{{{}}}", zones.iter().map(|z| z.to_string()).collect::<Vec<_>>().join(",")), unit: opt_text(at(b, "wialon_unit_id")), active: at(b, "active") != &json!(false), hours: work_hours(at(b, "work_hours"))? };
    need(!f.name.is_empty() && !f.login.is_empty(), "Ad və login boş ola bilməz")?;
    need(["boss", "super", "seller", "driver", "warehouse"].contains(&f.role.as_str()), "Rol səhvdir")?;
    Ok(f)
}
/// İşçi hüquqları: boss hər hesabı (super admin daxil) yaradır, dəyişir və silir; super admin yalnız satıcı, sürücü və anbardarı.
/// Boss hesabı tək olur: API ilə yaradılmır və silinmir.
fn staff_right(u: &Value, target_role: &str) -> bool {
    match target_role { "seller" | "driver" | "warehouse" => true, "super" => u["role"] == "boss", _ => false }
}
fn product_fields(b: &Value) -> R<Vec<P>> {
    let (name, price) = (trimmed(at(b, "name")), money(at(b, "price")));
    need(!name.is_empty() && price >= 0.0, "Ad və ya qiymət səhvdir")?;
    Ok(p![name, price, at(b, "is_canister") != &json!(false), at(b, "active") != &json!(false)])
}

// ── GPS ─────────────────────────────────────────────────────────────────────
/// İstifadəçinin görə biləcəyi maşınlar (sürücü yalnız özünü görür).
async fn units_for(g: &mut crate::gps::Gps, db: &mut Db, u: &Value) -> R<Vec<Value>> {
    let staff = db.rows("SELECT id, name, zone_id, wialon_unit_id FROM staff WHERE active AND wialon_unit_id IS NOT NULL", p![]).await?;
    let fold = |v: &Value| crate::zones::fold(v.as_str().unwrap_or(""));
    let mut units = g.units().await?;
    for un in units.iter_mut() {
        if let Some(st) = staff.iter().find(|st| st["wialon_unit_id"] == un["id"] || fold(&st["wialon_unit_id"]) == fold(&un["name"])) {
            un["staff_id"] = st["id"].clone(); un["staff_name"] = st["name"].clone(); un["zone_id"] = st["zone_id"].clone();
        }
    }
    if u["role"] == "driver" { units.retain(|un| un.get("staff_id") == Some(&u["id"])); }
    Ok(units)
}

// ── Daxili zəng: WebRTC siqnallaşması ───────────────────────────────────────
// Səs və görüntü telefonlar arasında birbaşa gedir; server yalnız "zəng gəlir / qəbul / bitdi" siqnallarını ötürür.
// Hər işçinin iki kanalı ola bilər: tətbiqin özü (ekran açıq olanda) və APK-nın arxa fon xidməti ("bg") — tətbiq bağlı olanda
// gələn zəngi və yeni sifarişi o göstərir. Hadisə hesabın bütün cihazlarının kanalına yazılır.
struct Waiting<'a> { app: &'a App, id: &'a str, gen: u64 }
impl Drop for Waiting<'_> { // cavab verildi və ya cihaz bağlantını kəsdi (sorğu atıldı) → kanal daha gözləmir
    fn drop(&mut self) { if let Some(p) = self.app.rtc.lock().unwrap().get_mut(self.id) { if p.gen == self.gen { p.waiting = false; } } }
}
/// Uzun sorğu: hadisə gələnədək (ən çox 25 san) gözləyir; eyni zamanda "onlayn" nişanıdır.
/// Hadisə işçinin bütün açıq kanallarına (pəncərələr və arxa fon xidməti).
fn rtc_push(app: &App, to: &str, ev: Value) {
    let mut m = app.rtc.lock().unwrap();
    m.entry(to.to_string()).or_default().seen = now_ms();
    for (_, p) in m.iter_mut().filter(|(k, _)| k.split('|').next() == Some(to)) {
        p.queue.push(ev.clone());
        p.notify.notify_waiters();
        if p.queue.len() > 300 { p.queue.drain(..100); }
    }
}

async fn rtc_poll(app: &App, c: &Ctx) -> Value {
    let bg = c.q("ch") == "bg";
    let (user, tok) = (c.u["id"].as_str().unwrap_or(""), &crate::sha(&c.token)[..16]);
    let id = if bg { format!("{user}|bg|{tok}") } else { format!("{user}|{tok}|{}", c.q("d").chars().take(12).collect::<String>()) };
    let (gen, notify) = {
        let (mut m, now) = (app.rtc.lock().unwrap(), now_ms());
        m.retain(|k, p| p.waiting || *k == id || now - p.seen < 120000); // bağlanmış pəncərələrin növbəsi yaddaşda qalmasın
        if !bg && !m.contains_key(&id) { // yeni açılan pəncərə: son zəng siqnalları (köhnələri aşağıda süzülür)
            let recent = m.get(user).map(|p| p.queue.clone()).unwrap_or_default();
            m.entry(id.clone()).or_default().queue = recent;
        }
        let p = m.entry(id.clone()).or_default();
        p.gen += 1;
        p.notify.notify_waiters(); // eyni kanalın əvvəlki gözləyən sorğusu buraxılır (boş cavab alır — aşağıda)
        p.seen = now_ms();
        (p.gen, p.notify.clone())
    };
    let wake = notify.notified(); // bu andan sonrakı oyatmalar itmir
    tokio::pin!(wake);
    let _waiting = Waiting { app, id: &id, gen };
    let wait = { let mut m = app.rtc.lock().unwrap(); let p = m.get_mut(&id).unwrap(); let w = p.gen == gen && p.queue.is_empty(); if w { p.waiting = true; } w };
    // arxa fon xidməti daha uzun gözləyir (telefonu az oyadır); Cloudflare 100 saniyədən sonra kəsir
    if wait { let _ = tokio::time::timeout(std::time::Duration::from_secs(if bg { 55 } else { 25 }), wake).await; }
    let mut m = app.rtc.lock().unwrap();
    let p = m.get_mut(&id).unwrap();
    // Bu sorğunu yenisi əvəz edibsə növbəyə toxunulmur: hadisələri canlı sorğu alsın. Cihaz bağlantını kəsibsə bura heç çatmır.
    if p.gen != gen { return json!({ "events": [] }); }
    p.waiting = false;
    p.seen = now_ms();
    let now = p.seen;
    json!({ "events": p.queue.drain(..).filter(|e| now - e["at"].as_i64().unwrap_or(0) < 60000).collect::<Vec<_>>() })
}

/// Zəng planı, bidon toplama və sayt məzmunu saytın (Node) məlumatıdır: tətbiq onu eyni serverdə saytdan soruşur, məntiq bir yerdə qalır.
/// Kimin etdiyi X-Actor başlığı ilə gedir (base64 JSON — başlıqda yalnız ASCII ola bilər).
async fn site(app: &App, post: bool, path: &str, c: &Ctx) -> R<Value> {
    if app.panel_key.len() < 32 { return err(503, "Sayt bağlantısı qurulmayıb"); }
    let who = json!({ "id": c.u["id"], "name": c.u["name"], "role": if is_admin(&c.u) { "admin" } else { "operator" } }).to_string();
    let url = format!("{}/{path}", app.site_api);
    let req = if post { app.http.post(url).json(&c.body) } else { app.http.get(url).query(&c.qs) };
    let got = async {
        let r = req.header("X-App-Key", &app.panel_key).header("X-Actor", base64::Engine::encode(&base64::engine::general_purpose::STANDARD, who))
            .timeout(std::time::Duration::from_secs(20)).send().await?;
        Ok::<_, reqwest::Error>((r.status().as_u16(), r.json::<Value>().await?))
    }.await;
    match got {
        Ok((200, v)) => Ok(v),
        Ok((st @ (400 | 403 | 404 | 409), v)) => err(st, v["error"].as_str().unwrap_or("Əməliyyat alınmadı")),
        Ok((st, _)) => { eprintln!("sayt: {path} → {st}"); err(503, "Sayt cavab vermir. Bir az sonra yoxlayın.") }
        Err(e) => { eprintln!("sayt: {}", e.without_url()); err(503, "Sayt cavab vermir. Bir az sonra yoxlayın.") }
    }
}

/// Saytın admin panelindəki zəng qeydləri → zəng tarixçəsi və bidon sayı. Hər qeyd yalnız bir dəfə yazılır (source_key).
async fn import_followups(db: &mut Db, data: &Value) -> R<(i32, i64, i32)> {
    let (mut added, mut missing, mut bidon) = (0, 0, 0);
    for (id, f) in data.as_object().into_iter().flatten() {
        let Some(c) = db.row("SELECT id FROM customers WHERE id = $1::bigint", p![id]).await? else { missing += 1; continue; };
        let mut sum = 0; // düzəlişlər birlikdə tətbiq olunur: tək-tək yazılsa, aralıqda sıfırda kəsilib cəmi pozur
        for h in f["history"].as_array().into_iter().flatten() {
            let kind = h["type"].as_str().unwrap_or("");
            if !["talked", "not_talked", "note", "canister", "pickup_request", "pickup_done"].contains(&kind) { continue; }
            let delta = parse_int(at(h, "delta")).unwrap_or(0);
            let result = match kind { "pickup_request" => Some("Bidonu qaytaracaq".into()), "canister" | "pickup_done" => Some(format!("Bidon {delta:+}")), _ => opt_text(at(h, "result")) };
            let new = db.exec("INSERT INTO calls (customer_id, talked, result, note, by_name, created_at, source_key) VALUES ($1::bigint,$2::bool,$3,$4,$5,$6::timestamptz,$7) ON CONFLICT DO NOTHING",
                p![s(&c["id"]), kind == "talked", result, opt_text(at(h, "note")), opt_text(at(h, "by")), text(at(h, "at")), format!("{id}:{}:{kind}", text(at(h, "at")))]).await?;
            if new == 0 { continue; }
            added += 1; sum += delta;
        }
        if sum != 0 {
            db.exec("UPDATE customers SET canister_count = GREATEST(0, canister_count + $1::int), updated_at = now() WHERE id = $2::bigint", p![sum, s(&c["id"])]).await?;
            bidon += sum;
        }
    }
    Ok((added, bidon, missing))
}

/// Parol yoxlaması (sabit vaxtlı müqayisə).
async fn pass_ok(st: &Value, pw: String) -> bool {
    let (salt, hash) = (text(&st["pass_salt"]), text(&st["pass_hash"]).to_lowercase());
    tokio::task::spawn_blocking(move || {
        let a = hash_pass(&pw, &salt);
        a.len() == hash.len() && a.bytes().zip(hash.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
    }).await.unwrap_or(false)
}

/// Tətbiqdə yaradılmış işçi saytın panelində: boss və super admin → "boss", panelin bütün işlərinə icazəsi olan satıcı → "operator".
/// Panel bütün müştəriləri göstərir, ona görə sürücü və anbardar girə bilmir. `stamp` parol dəyişəndə dəyişir → paneldəki giriş bağlanır.
fn panel_user(st: &Value) -> Option<Value> {
    let role = if crate::is_admin(st) { "boss" }
        else if st["role"] == "seller" && ["customers", "customers_edit", "orders", "calls"].iter().all(|p| can(st, p)) { "operator" }
        else { return None; };
    Some(json!({ "id": st["id"], "name": st["name"], "email": st["login"], "role": role, "stamp": sha(&text(&st["pass_hash"]))[..16] }))
}

/// Hesabatın dövrü. `a`/`b` — Bakı vaxtı ilə başlanğıc (daxil) və son (daxil deyil). Mətnə yalnız oxunub yenidən yazılmış tarix və saat düşür.
struct ReportSpan { from: chrono::NaiveDate, to: chrono::NaiveDate, a: String, b: String, timed: bool, asked: bool }
fn report_span(c: &Ctx) -> R<ReportSpan> {
    let date = |k: &str| chrono::NaiveDate::parse_from_str(c.q(k), "%Y-%m-%d").ok().filter(|_| is_date_s(c.q(k)));
    let time = |k: &str| match c.q(k) { "" => Some(None), t => chrono::NaiveTime::parse_from_str(t, "%H:%M").ok().map(Some) };
    let asked = !c.q("from").is_empty();
    let (from, to) = if asked {
        match (date("from"), date(if c.q("to").is_empty() { "from" } else { "to" })) { (Some(x), Some(y)) => (x, y), _ => return err(400, "Tarix səhvdir") }
    } else { // 1.7.14 və əvvəlki versiyalar: bu günlə bitən dövr
        let to = chrono::NaiveDate::parse_from_str(&crate::db::today_baku(), "%Y-%m-%d").unwrap_or_default();
        (to - chrono::Duration::days(match c.q("period") { "day" => 0, "month" => 29, "year" => 364, _ => 6 }), to)
    };
    let (Some(t1), Some(t2)) = (time("t1"), time("t2")) else { return err(400, "Saat səhvdir"); };
    need((0..=3700).contains(&(to - from).num_days()), "Tarix aralığı səhvdir")?;
    let a = from.and_time(t1.unwrap_or_default());
    let b = match t2 { Some(t) => to.and_time(t), None => (to + chrono::Duration::days(1)).and_time(chrono::NaiveTime::default()) };
    need(a < b, "Son vaxt başlanğıcdan sonra olmalıdır")?;
    let lit = |t: chrono::NaiveDateTime| format!("TIMESTAMPTZ '{}'", t.format("%Y-%m-%d %H:%M"));
    Ok(ReportSpan { from, to, a: lit(a), b: lit(b), timed: asked && (t1.is_some() || t2.is_some()), asked })
}

pub async fn route(app: &Arc<App>, name: &str, c: &Ctx, db: &mut Db) -> R<Value> {
    let (u, b) = (&c.u, &c.body);
    let uid = s(&u["id"]);
    Ok(match name {
        "POST /api/login" => {
            { // ponytail: yaddaşda, tək proses üçün kifayətdir
                let (mut m, now) = (app.logins.lock().unwrap(), now_ms());
                let tries = m.entry(c.ip.clone()).or_default();
                tries.retain(|t| now - t < 600_000);
                if tries.len() >= 10 { return err(429, "Çox cəhd. 10 dəqiqə sonra yoxlayın."); }
                tries.push(now);
            }
            let found = db.row("SELECT * FROM staff WHERE lower(login) = lower($1) AND active", p![trimmed(at(b, "login"))]).await?;
            let ok = match &found { Some(st) => pass_ok(st, text(at(b, "password"))).await, None => false };
            let Some(st) = found.filter(|_| ok) else { return err(401, "Login və ya parol səhvdir"); };
            let token = hex::encode(random_bytes::<32>());
            db.exec("INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES ($1, $2::uuid, now() + interval '60 days')", p![sha(&token), s(&st["id"])]).await?;
            json!({ "token": token, "user": user_out(&st) })
        }
        "POST /api/logout" => { db.exec("DELETE FROM sessions WHERE token_hash = $1", p![sha(&c.token)]).await?; json!({}) }

        "GET /api/bootstrap" => obj(vec![
            ("user", user_out(u)),
            ("zones", db.rows("SELECT id, name, active FROM zones ORDER BY name", p![]).await?.into()),
            ("products", db.rows("SELECT id, name, price, is_canister, active FROM products ORDER BY id", p![]).await?.into()),
            ("drivers", db.rows("SELECT id, name, zone_id, zone_ids FROM staff WHERE role = 'driver' AND active ORDER BY name", p![]).await?.into()),
            ("settings", settings(db).await?),
            ("expense_templates", db.rows("SELECT id, category, amount, COALESCE(note, '') AS note, staff_id FROM expense_templates ORDER BY id", p![]).await?.into()),
            ("release", app.latest_release()),
        ]),

        // Müştərilər
        "GET /api/customers" => {
            let (q, filter, zone, drv) = (c.q("q").trim().to_string(), c.q("filter"), zone_scope(c.q("zone")), driver_scope(u));
            let days = fmt(or(num(at(&settings(db).await?, "inactive_days")), 90.0));
            let inactive = format!("(c.last_order_at IS NULL OR c.last_order_at < now() - make_interval(days => {days}))");
            let rows = db.rows(&format!(
                "SELECT c.id, c.name, c.phone, c.phone_names, c.address, c.address_url, c.addresses, c.zone_id, c.canister_count, c.last_order_at, b.debt, {PRICES}
                 FROM customers c JOIN customer_balance b ON b.customer_id = c.id
                 WHERE c.active AND ($1 = '' OR {NAME_HIT} OR c.phone ILIKE $6 OR c.id::text = $1)
                   AND ($3::int[] IS NULL OR c.zone_id = ANY($3::int[])) AND {m7}
                   AND ($4 <> 'debt' OR b.debt > 0) AND ($4 <> 'paid' OR b.debt <= 0) AND ($4 <> 'inactive' OR {inactive}) AND ($4 <> 'incomplete' OR {INCOMPLETE})
                 ORDER BY {}, c.id LIMIT $8::int OFFSET $5::int", if filter == "debt" { "b.debt DESC" } else { "c.name" }, m7 = mine(7)),
                p![&q, format!("%{q}%"), zone.clone(), filter, or(num_s(c.q("offset")), 0.0), phone_like(&q), drv.clone(),
                   parse_int(&json!(c.q("limit"))).unwrap_or(50).clamp(1, 5000).to_string()]).await?; // açıq siyahı yenilənəndə artıq yüklənmiş sətirlər bir dəfəyə gəlir
            let counts = db.row(&format!(
                "SELECT count(*)::int AS total, count(*) FILTER (WHERE b.debt > 0)::int AS debt, count(*) FILTER (WHERE {inactive})::int AS inactive, count(*) FILTER (WHERE {INCOMPLETE})::int AS incomplete
                 FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.active AND ($1::int[] IS NULL OR c.zone_id = ANY($1::int[])) AND {}", mine(2)), p![zone, drv]).await?;
            json!({ "rows": rows, "counts": counts })
        }
        "GET /api/customers/:id" => {
            let Some(cust) = db.row(&format!("SELECT c.*, b.debt, {PRICES} FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.id = $1::bigint"), p![&c.id]).await? else { return err(404, "Müştəri tapılmadı"); };
            let id = s(&cust["id"]);
            let orders = db.rows(&format!("{ORDER_SELECT} WHERE o.customer_id = $1::bigint ORDER BY o.plan_date DESC, o.id DESC LIMIT 20"), p![id.clone()]).await?;
            let payments = db.rows(
                "SELECT p.id, p.amount, p.method, p.note, p.paid_at, s.name AS staff_name FROM payments p LEFT JOIN staff s ON s.id = p.collected_by
                 WHERE p.customer_id = $1::bigint ORDER BY p.paid_at DESC LIMIT 20", p![id]).await?;
            let calls = if can(u, "calls") { db.rows(
                "SELECT k.id, k.talked, k.result, k.note, k.created_at, COALESCE(s.name, k.by_name) AS staff_name FROM calls k LEFT JOIN staff s ON s.id = k.staff_id
                 WHERE k.customer_id = $1::bigint ORDER BY k.created_at DESC LIMIT 20", p![s(&cust["id"])]).await? } else { vec![] };
            merge(Some(cust), vec![("orders", orders.into()), ("payments", payments.into()), ("calls", calls.into())])
        }
        "POST /api/customers" => {
            let (f, debt) = (customer_fields(b)?, money_or0(at(b, "opening_debt")));
            need(!debt.is_nan(), "Borc məbləği səhvdir")?;
            let zone = body_zone(db, b, &f.address, &f.address_url).await?;
            let extra = extra_addrs(db, b).await?;
            let names = phone_names(b, &f.phone);
            let r = db.row("INSERT INTO customers (name, phone, address, address_url, note, canister_count, zone_id, opening_debt, addresses, phone_names)
                    VALUES ($1,$2,$3,$4,$5,$6::int,$7::int,$8::numeric,COALESCE($9::jsonb, '[]'),COALESCE($10::jsonb, '{}')) RETURNING id, zone_id",
                p![f.name, f.phone, f.address, f.address_url, f.note, f.canisters, zone, debt, extra, names]).await?.unwrap_or(Value::Null);
            refresh_coords(db, s(&r["id"])).await?;
            set_repeat(db, b, s(&r["id"])).await?;
            r
        }
        "PUT /api/customers/:id" => {
            let f = customer_fields(b)?;
            // Toqquşma: cihaz dəyişikliyi köhnə nüsxə üzərində edibsə (oflayn) və müştəri o vaxtdan dəyişibsə — istifadəçi qərar verir (force)
            if truthy(at(b, "base_updated_at")) && !truthy(at(b, "force")) {
                let ms = |v: &Value| v.as_str().and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()).map(|t| t.timestamp_millis());
                let cur = db.row("SELECT updated_at FROM customers WHERE id = $1::bigint", p![&c.id]).await?;
                if let (Some(now), Some(base)) = (cur.as_ref().and_then(|r| ms(&r["updated_at"])), ms(at(b, "base_updated_at"))) {
                    if now - base > 1000 { return err(409, "Müştəri başqa cihazda dəyişdirilib"); }
                }
            }
            let zone = body_zone(db, b, &f.address, &f.address_url).await?;
            let extra = extra_addrs(db, b).await?;
            set_repeat(db, b, Some(c.id.clone())).await?;
            let names = phone_names(b, &f.phone);
            // xəritə keçidi yalnız açıq-aşkar göndəriləndə dəyişir (sahəsiz sorğu onu silməsin)
            match db.row("UPDATE customers SET name=$1, phone=$2, address=$3, address_url=CASE WHEN $10::bool THEN $4 ELSE address_url END, note=$5, canister_count=$6::int, zone_id=$7::int, addresses=COALESCE($9::jsonb, addresses), phone_names=COALESCE($11::jsonb, phone_names), updated_at=now()
                          WHERE id=$8::bigint RETURNING id", p![f.name, f.phone, f.address, f.address_url, f.note, f.canisters, zone, &c.id, extra, b.get("address_url").is_some(), names]).await? {
                Some(r) => { refresh_coords(db, Some(c.id.clone())).await?; r }
                None => return err(404, "Müştəri tapılmadı"),
            }
        }
        "DELETE /api/customers/:id" => { // soft-delete
            db.exec("UPDATE customers SET active = false, updated_at = now() WHERE id = $1::bigint", p![&c.id]).await?;
            json!({})
        }

        // Saytın admin paneli
        "GET /api/panel/customers" => json!(db.rows(
            "SELECT c.id, c.name, COALESCE(c.phone, '') AS phone, COALESCE(c.address, '') AS address, COALESCE(c.address_url, '') AS address_url, COALESCE(c.note, '') AS note, c.zone_id, c.canister_count,
               c.created_at, c.last_order_at, c.updated_at AS revision, b.debt::float AS debt,
               (SELECT COALESCE(sum(total_amount), 0)::float FROM orders WHERE customer_id = c.id AND status = 'completed') AS bought,
               (SELECT COALESCE(sum(amount), 0)::float FROM payments WHERE customer_id = c.id) AS paid,
               (SELECT jsonb_agg(jsonb_build_object('talked', k.talked, 'result', k.result, 'note', k.note, 'at', k.created_at, 'by', s.name) ORDER BY k.created_at)
                FROM calls k LEFT JOIN staff s ON s.id = k.staff_id WHERE k.customer_id = c.id AND k.source_key IS NULL) AS calls
             FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.active ORDER BY c.id DESC", p![]).await?),
        "POST /api/panel/followups" => { let (added, ..) = import_followups(db, b).await?; json!({ "added": added }) }

        // Sayt panelində giriş etmiş adam üçün tətbiq hesabı: operator satıcı hüququ ilə yaranır (sonra boss "İşçilər"dən dəyişir),
        // panelin admini (manage) super admin olur — telefonda nə varsa paneldə də olsun. Onu məhdudlaşdırmaq üçün boss hesabı söndürür.
        // Parolu yoxdur (birbaşa giriş mümkün deyil); boss söndürsə və ya silsə yenidən açılmır.
        // Tətbiqdə yaradılmış işçinin panelə girişi. Cəhd sayını sayt məhdudlaşdırır. Səhv login/parol → {}.
        "POST /api/panel/login" => {
            let found = db.row("SELECT * FROM staff WHERE lower(login) = lower($1) AND active AND NOT deleted", p![trimmed(at(b, "login"))]).await?;
            match found {
                Some(st) if pass_ok(&st, text(at(b, "password"))).await => match panel_user(&st) {
                    Some(v) => v,
                    None => return err(409, "Bu hesab panel üçün deyil. xanliqlar.az/app ünvanından daxil olun."),
                },
                _ => json!({}),
            }
        }
        // Paneldəki açıq giriş hər sorğuda yoxlanır: söndürülən, silinən və ya icazəsi alınan işçi dərhal çıxır.
        "GET /api/panel/staff/:id" => db.row("SELECT * FROM staff WHERE id::text = $1 AND active AND NOT deleted", p![&c.id]).await?.and_then(|st| panel_user(&st)).unwrap_or(json!({})),
        "POST /api/panel/session" if truthy(at(b, "staff")) => { // tətbiqin öz işçisi — ayrıca "sayt:" hesabı yaranmır
            let Some(st) = db.row("SELECT * FROM staff WHERE id::text = $1 AND active AND NOT deleted", p![trimmed(at(b, "id"))]).await?.filter(|st| panel_user(st).is_some()) else { return err(409, "Bu hesab bağlanıb. Boss ilə əlaqə saxlayın."); };
            let token = hex::encode(random_bytes::<32>());
            db.exec("INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES ($1, $2::uuid, now() + interval '12 hours')", p![sha(&token), s(&st["id"])]).await?;
            json!({ "token": token })
        }
        "POST /api/panel/session" => {
            let (id, name) = (trimmed(at(b, "id")), trimmed(at(b, "name")));
            need(!id.is_empty() && !name.is_empty(), "İstifadəçi səhvdir")?;
            let login = format!("sayt:{id}");
            let seller = ["customers", "customers_edit", "orders", "payments", "calls", "debts", "gps"];
            let full = truthy(at(b, "full"));
            let perms: Map<String, Value> = PERMS.iter().map(|p| (p.to_string(), json!(seller.contains(p) || (full && ["reports", "stock", "prices"].contains(p))))).collect();
            db.exec("INSERT INTO staff (name, login, pass_hash, pass_salt, role, permissions) SELECT $1, $2, 'x', 'x', 'seller', $3::jsonb
                     WHERE NOT EXISTS (SELECT 1 FROM staff WHERE login = $2 OR login LIKE $2 || '#%') ON CONFLICT DO NOTHING", p![name, &login, Value::Object(perms).to_string()]).await?;
            let Some(st) = db.row("SELECT id FROM staff WHERE login = $1 AND active", p![&login]).await? else { return err(409, "Bu hesab üçün satış və kassa bağlanıb. Boss ilə əlaqə saxlayın."); };
            // 1.6.1-dən əvvəl yaranmış panel admini: satışda qiymət icazəsi (boss söndürübsə toxunulmur)
            if full { db.exec("UPDATE staff SET permissions = permissions || '{\"prices\": true}' WHERE id = $1::uuid AND role = 'seller' AND permissions->'prices' IS NULL", p![s(&st["id"])]).await?; }
            if truthy(at(b, "manage")) { db.exec("UPDATE staff SET role = 'super', permissions = '{}' WHERE id = $1::uuid AND role = 'seller'", p![s(&st["id"])]).await?; }
            let token = hex::encode(random_bytes::<32>());
            db.exec("INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES ($1, $2::uuid, now() + interval '12 hours')", p![sha(&token), s(&st["id"])]).await?;
            json!({ "token": token })
        }

        // Oflayn nüsxə: istifadəçinin görməyə icazəsi olan müştərilər və yaxın günlərin sifarişləri (cihazda IndexedDB-də saxlanır)
        "GET /api/sync" => {
            let (at_, days) = (crate::db::now_iso(), or(num(at(&settings(db).await?, "inactive_days")), 90.0));
            let customers = if can(u, "customers") { db.rows(&format!(
                "SELECT c.id, c.name, c.phone, c.phone_names, c.address, c.address_url, c.addresses, c.note, c.zone_id, c.canister_count, c.last_order_at, c.updated_at, b.debt, {PRICES}
                 FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.active AND {} ORDER BY c.name", mine(1)),
                p![driver_scope(u)]).await? } else { vec![] };
            let orders = if can(u, "orders") || can(u, "deliver") { db.rows(&format!(
                "{ORDER_SELECT} WHERE o.plan_date BETWEEN current_date - 14 AND current_date + 21 AND ($1::uuid IS NULL OR o.driver_id = $1::uuid) ORDER BY o.plan_date, o.id"),
                p![if can(u, "orders") { None } else { uid }]).await? } else { vec![] };
            json!({ "at": at_, "inactive_days": jn(days), "customers": customers, "orders": orders })
        }

        // Sifarişlər
        "GET /api/orders" if c.q("overdue") == "1" => { // keçmiş günə planlı, hələ çatdırılmamış
            let driver = if can(u, "orders") { None } else { uid };
            db.rows(&format!("{ORDER_SELECT} WHERE o.status = 'pending' AND o.plan_date < current_date AND ($1::uuid IS NULL OR o.driver_id = $1::uuid) ORDER BY o.plan_date, o.id LIMIT 200"), p![driver]).await?.into()
        }
        "GET /api/orders" => {
            let q = c.q("q").trim().to_string();
            let from = c.q("from");
            let to = Some(c.q("to")).filter(|t| !t.is_empty()).unwrap_or(from);
            need((!q.is_empty() && from.is_empty()) || (is_date_s(from) && is_date_s(to)), "Tarix səhvdir")?;
            if !q.is_empty() { // axtarış: bütün günlər (və ya seçilmiş aralıq) üzrə ad, telefon, ünvan və ya sifariş nömrəsi, ən yenisi əvvəl
                let driver = if can(u, "orders") { None } else { uid };
                return Ok(db.rows(&format!("{ORDER_SELECT} WHERE ($1::uuid IS NULL OR o.driver_id = $1::uuid)
                    AND ({NAME_HIT} OR ($3::text IS NOT NULL AND c.phone ILIKE $3) OR COALESCE(o.address, c.address) ILIKE $2 OR o.id::text = $4 OR c.id::text = $4)
                    AND ($5::date IS NULL OR o.plan_date BETWEEN $5::date AND $6::date)
                    ORDER BY o.id::text = $4 DESC, c.id::text = $4 DESC, o.plan_date DESC, o.id DESC LIMIT 500"),
                    // qısa rəqəm (sifariş nömrəsi) telefonların içində axtarılmır; nömrə uyğunluğu əvvəldə
                    p![driver, format!("%{q}%"), (q.chars().filter(char::is_ascii_digit).count() >= 5).then(|| phone_like(&q)), &q, Some(from).filter(|f| !f.is_empty()), Some(to).filter(|_| !from.is_empty())]).await?.into());
            }
            let driver = if can(u, "orders") { Some(c.q("driver")).filter(|d| is_uuid_s(d)).map(String::from) } else { uid };
            let zone = num_s(c.q("zone"));
            db.rows(&format!("{ORDER_SELECT} WHERE o.plan_date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR o.driver_id = $3::uuid)
                              AND ($4::int IS NULL OR o.zone_id = $4::int) ORDER BY o.plan_date, o.id"),
                p![from, to, driver, (zone != 0.0 && !zone.is_nan()).then_some(zone)]).await?.into()
        }
        "GET /api/orders/:id" => {
            match db.row(&format!("{ORDER_SELECT} WHERE o.id = $1::bigint AND ($2::uuid IS NULL OR o.driver_id = $2::uuid)"), p![&c.id, if can(u, "orders") { None } else { uid }]).await? {
                Some(o) => o,
                None => return err(404, "Sifariş tapılmadı"),
            }
        }
        "POST /api/orders" => {
            need(is_date(at(b, "plan_date")), "Plan günü seçilməyib")?;
            let pickup = truthy(at(b, "pickup")); // satışsız tapşırıq: yalnız boş bidon götürülür
            let none = vec![];
            let items = at(b, "items").as_array().unwrap_or(&none);
            need(pickup || !items.is_empty(), "Məhsul seçilməyib")?;
            let cu = at(b, "client_uuid");
            need(!truthy(cu) || is_uuid(cu), "client_uuid səhvdir")?;
            if truthy(cu) { // offline təkrar göndəriş → mövcud sifariş
                if let Some(dup) = db.row("SELECT id, driver_id FROM orders WHERE client_uuid = $1::uuid", p![s(cu)]).await? { return Ok(dup); }
            }
            let paid = money_or0(at(b, "paid")); // satış yazılanda alınan pul; qalanı çatdıranda alınır
            need(paid >= 0.0 && (paid == 0.0 || !pickup), "Məbləğ səhvdir")?;
            if paid > 0.0 && !can(u, "payments") { return err(403, "Ödəniş yazmaq icazəniz yoxdur"); }
            let Some(cust) = db.row("SELECT id, zone_id, addresses, address, address_url FROM customers WHERE id = $1::bigint AND active", p![num(at(b, "customer_id"))]).await? else { return err(400, "Müştəri tapılmadı"); };
            // address_n: 0 — əsas ünvan, k — müştərinin k-cı əlavə ünvanı
            let n = parse_int(at(b, "address_n")).unwrap_or(0).max(0) as usize;
            let extra = if n > 0 { cust["addresses"].as_array().and_then(|a| a.get(n - 1)).cloned() } else { None };
            need(n == 0 || extra.is_some(), "Ünvan tapılmadı")?;
            // əl ilə yazılmış ünvan yalnız bu satışa aiddir, müştərinin kartı dəyişmir
            let typed = trimmed(at(b, "address"));
            let extra = if typed.is_empty() { extra } else {
                let url = first_url(&text(at(b, "address_url")));
                let z = detect_zone(db, &typed, &url).await?;
                Some(json!({ "address": typed, "address_url": url, "zone_id": z }))
            };
            let own = n == 0 && extra.is_none();
            let mut zone = if truthy(at(b, "zone_id")) { Some(num(at(b, "zone_id"))) } else { extra.as_ref().and_then(|x| x["zone_id"].as_f64()).or(cust["zone_id"].as_f64()) }.filter(|z| *z != 0.0);
            if zone.is_none() && own { zone = detect_zone(db, &text(&cust["address"]), &text(&cust["address_url"])).await?.map(|z| z as f64); } // kartda zona yoxdur → ünvandan
            let plan = s(at(b, "plan_date"));
            let (mut driver, mut driver_name) = (None, Value::Null);
            if !can(u, "orders") { driver = uid.clone(); } // sürücü öz adına satış yaradır
            else if is_uuid(at(b, "driver_id")) { driver = s(at(b, "driver_id")); }
            else if let Some(z) = zone.filter(|z| !z.is_nan()) {
                let pick = db.row(
                    "SELECT s.id, s.name FROM staff s
                     LEFT JOIN orders o ON o.driver_id = s.id AND o.plan_date = $2::date AND o.status = 'pending'
                     WHERE s.role = 'driver' AND s.active AND $1::int = ANY(s.zone_ids)
                     GROUP BY s.id ORDER BY count(o.id), s.name LIMIT 1", p![z, plan.clone()]).await?;
                if let Some(d) = pick { driver = s(&d["id"]); driver_name = d["name"].clone(); }
            }
            let (total, lines) = order_lines(db, items, &Value::Null, s(&cust["id"]), can(u, "prices")).await?;
            // Bidon girovu: yeni verilən bidonun dəyəri (Ayarlar → "Bidon dəyəri") sifarişin məbləğinə əlavə olunur
            let deposit = parse_int(at(b, "deposit")).unwrap_or(0);
            need((0..=50).contains(&deposit) && (deposit == 0 || !pickup), "Girov sayı səhvdir")?;
            let dep_amount = deposit as f64 * or(num(at(&settings(db).await?, "canister_price")), 15.0);
            let total = total + dep_amount;
            let o = db.row(
                "INSERT INTO orders (client_uuid, customer_id, driver_id, zone_id, plan_date, total_amount, note, created_by, pickup, address, address_url, deposit, deposit_amount)
                 VALUES ($1::uuid,$2::bigint,$3::uuid,$4::int,$5::date,$6::numeric,$7,$8::uuid,$9::bool,$10,$11,$12::int,$13::numeric) RETURNING id, driver_id",
                p![s(cu).filter(|_| truthy(cu)), s(&cust["id"]), driver, zone, plan, format!("{total:.2}"), opt_text(at(b, "note")), uid.clone(), pickup,
                   extra.as_ref().map(|x| text(&x["address"])), extra.as_ref().map(|x| text(&x["address_url"])), deposit.to_string(), format!("{dep_amount:.2}")]).await?.unwrap_or(Value::Null);
            for (pid, qty, price) in lines {
                db.exec("INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1::bigint,$2::int,$3::int,$4::numeric)", p![s(&o["id"]), pid, qty, price]).await?;
            }
            if paid > 0.0 {
                db.exec("INSERT INTO payments (customer_id, order_id, collected_by, amount, method) VALUES ($1::bigint,$2::bigint,$3::uuid,$4::numeric,$5)",
                    p![s(&cust["id"]), s(&o["id"]), uid, paid, if at(b, "method") == "transfer" { "transfer" } else { "cash" }]).await?;
            }
            if own && zone.is_some() && !truthy(&cust["zone_id"]) { db.exec("UPDATE customers SET zone_id = $1::int WHERE id = $2::bigint", p![zone, s(&cust["id"])]).await?; }
            merge(Some(o), vec![("driver_name", driver_name)])
        }
        // Sürücü (yalnız "deliver") öz gözləyən sifarişində günü və sayı dəyişə bilir; status, sürücü və silmə — "orders" icazəsi ilə.
        "PUT /api/orders/:id" => {
            let Some(o) = db.row("SELECT * FROM orders WHERE id = $1::bigint FOR UPDATE", p![&c.id]).await? else { return err(404, "Sifariş tapılmadı"); };
            let (admin, id) = (can(u, "orders"), s(&o["id"]));
            if !admin && o["driver_id"] != u["id"] { return err(403, "Bu sifariş sizə aid deyil"); }
            let asked = at(b, "status").as_str().filter(|x| admin && ["pending", "cancelled"].contains(x));
            if o["status"] == "completed" {
                // çatdırılmış sifarişdə yalnız status dəyişir (ləğv və ya gözləyənə qaytarma) və çatdırmanın təsiri geri alınır
                let Some(st) = asked else { return err(409, "Tamamlanmış sifariş dəyişdirilə bilməz"); };
                undo_complete(db, &o).await?;
                db.exec("UPDATE orders SET status = $1, completed_at = NULL, returned = NULL, bidon_delta = NULL WHERE id = $2::bigint", p![st, id]).await?;
                return Ok(json!({}));
            }
            if !admin && o["status"] != "pending" { return err(409, "Sifariş artıq bağlanıb"); }
            let status = asked.map(String::from).or(s(&o["status"]));
            if status.as_deref() == Some("cancelled") { db.exec("DELETE FROM payments WHERE order_id = $1::bigint", p![id.clone()]).await?; } // qabaqcadan alınan ödəniş də geri qayıdır
            let date = if is_date(at(b, "plan_date")) { s(at(b, "plan_date")) } else { s(&o["plan_date"]) };
            let driver = match b.get("driver_id").filter(|_| admin) { Some(d) => s(d).filter(|_| is_uuid(d)), None => s(&o["driver_id"]) };
            db.exec("UPDATE orders SET status=$1, plan_date=$2::date, driver_id=$3::uuid WHERE id=$4::bigint", p![status, date, driver, id.clone()]).await?;
            if let Some(n) = b.get("note") {
                need(text(n).chars().count() <= 2000, "Qeyd çox uzundur")?;
                db.exec("UPDATE orders SET note = $1 WHERE id = $2::bigint", p![opt_text(n), id.clone()]).await?;
            }
            // Ünvan və xəritə keçidi: yalnız bu sifarişə yazılır. Mətn dəyişibsə zona yenidən ünvandan tapılır; müştərinin kartında keçid boşdursa ora da düşür.
            if b.get("address").is_some() || b.get("address_url").is_some() {
                let cur = db.row("SELECT COALESCE(o.address, c.address, '') AS address, o.address IS NULL AS own, COALESCE(c.address_url, '') AS card_url, COALESCE(CASE WHEN o.address IS NULL THEN c.address_url ELSE o.address_url END, '') AS url FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1::bigint", p![id.clone()]).await?.unwrap_or(Value::Null);
                let old = text(&cur["address"]);
                let url = match b.get("address_url") { Some(v) => first_url(&text(v)), None => text(&cur["url"]) }; // göndərilməyən keçid silinmir
                let addr = Some(trimmed(at(b, "address"))).filter(|a| !a.is_empty()).unwrap_or(old.clone());
                need(addr.chars().count() <= 2000 && url.chars().count() <= 2048, "Ünvan çox uzundur")?;
                let zone = if addr != old || url != text(&cur["url"]) { detect_zone(db, &addr, &url).await? } else { None };
                db.exec("UPDATE orders SET address = $1, address_url = $2, zone_id = COALESCE($3::int, zone_id) WHERE id = $4::bigint", p![&addr, &url, zone, id.clone()]).await?;
                if truthy(&cur["own"]) && addr == old && text(&cur["card_url"]).is_empty() && !url.is_empty() {
                    db.exec("UPDATE customers SET address_url = $1, updated_at = now() WHERE id = $2::bigint", p![&url, s(&o["customer_id"])]).await?;
                }
            }
            if let Some(items) = b.get("items").and_then(Value::as_array).filter(|a| !a.is_empty() || truthy(&o["pickup"])) {
                let old = db.rows("SELECT product_id, unit_price FROM order_items WHERE order_id = $1::bigint", p![id.clone()]).await?;
                let (total, lines) = order_lines(db, items, &Value::Array(old), s(&o["customer_id"]), can(u, "prices")).await?;
                db.exec("DELETE FROM order_items WHERE order_id = $1::bigint", p![id.clone()]).await?;
                for (pid, qty, price) in lines {
                    db.exec("INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1::bigint,$2::int,$3::int,$4::numeric)", p![id.clone(), pid, qty, price]).await?;
                }
                db.exec("UPDATE orders SET total_amount = $1::numeric + deposit_amount WHERE id = $2::bigint", p![format!("{total:.2}"), id]).await?;
            }
            json!({})
        }
        "DELETE /api/orders/:id" => {
            let Some(o) = db.row("SELECT * FROM orders WHERE id = $1::bigint FOR UPDATE", p![&c.id]).await? else { return Ok(json!({})); };
            if o["status"] == "completed" { undo_complete(db, &o).await?; }
            db.exec("DELETE FROM payments WHERE order_id = $1::bigint", p![s(&o["id"])]).await?;
            db.exec("DELETE FROM orders WHERE id = $1::bigint", p![s(&o["id"])]).await?;
            json!({})
        }
        "POST /api/orders/:id/complete" => {
            let (paid, returned, pay) = (money_or0(at(b, "paid")), parse_int(at(b, "returned")).unwrap_or(0).max(0), at(b, "pay_uuid"));
            // Müştəridəki bidon sayını sürücü əllə düzəldibsə — o say yazılır, yoxsa: indiki + verilən − qaytarılan
            let total = parse_int(at(b, "canister_total")).map(|t| t.max(0).to_string());
            need(paid >= 0.0, "Məbləğ səhvdir")?;
            need(!truthy(pay) || is_uuid(pay), "pay_uuid səhvdir")?;
            let pay_id = s(pay).filter(|_| truthy(pay));
            let Some(o) = db.row("SELECT * FROM orders WHERE id = $1::bigint FOR UPDATE", p![&c.id]).await? else { return err(404, "Sifariş tapılmadı"); };
            if !can(u, "orders") && o["driver_id"] != u["id"] { return err(403, "Bu sifariş sizə aid deyil"); }
            if o["status"] == "cancelled" { return err(409, "Sifariş ləğv edilib"); }
            if o["status"] == "completed" { // eyni əməliyyatın təkrarı → ok; başqa cihaz artıq çatdırıbsa → toqquşma
                let same = pay_id.is_none() || db.row("SELECT 1 AS x FROM payments WHERE client_uuid = $1::uuid", p![pay_id]).await?.is_some();
                return if same { Ok(json!({})) } else { err(409, "Sifariş artıq başqa cihazda çatdırılıb") };
            }
            if o["status"] == "pending" { // təkrar göndərişdə (offline) ikinci dəfə tətbiq olunmur
                let n = db.row("SELECT COALESCE(sum(i.qty), 0)::int AS n FROM order_items i JOIN products p ON p.id = i.product_id
                                WHERE i.order_id = $1::bigint AND p.is_canister", p![s(&o["id"])]).await?.map(|r| num(&r["n"])).unwrap_or(0.0);
                // faktiki təsir saxlanır: say 0-da dayananda (qaytarılan yazılandan çox olanda) geri alma artıq bidon yaratmasın
                db.exec("UPDATE orders SET status = 'completed', completed_at = now(), returned = $2::int,
                           bidon_delta = (SELECT COALESCE($4::int, GREATEST(0, canister_count + $3::int - $2::int)) - canister_count FROM customers WHERE id = orders.customer_id) WHERE id = $1::bigint", p![s(&o["id"]), returned, n, total.clone()]).await?;
                db.exec("UPDATE customers SET deposit_count = deposit_count + $1::int WHERE id = $2::bigint", p![s(&o["deposit"]).unwrap_or("0".into()), s(&o["customer_id"])]).await?;
                db.exec("UPDATE customers SET canister_count = COALESCE($4::int, GREATEST(0, canister_count + $1::int - $2::int)), last_order_at = now(), updated_at = now() WHERE id = $3::bigint",
                    p![n, returned, s(&o["customer_id"]), total]).await?;
            }
            if paid > 0.0 {
                db.exec("INSERT INTO payments (client_uuid, customer_id, order_id, collected_by, amount, method)
                         VALUES ($1::uuid,$2::bigint,$3::bigint,$4::uuid,$5::numeric,$6) ON CONFLICT (client_uuid) DO NOTHING",
                    p![pay_id, s(&o["customer_id"]), s(&o["id"]), uid, paid, if at(b, "method") == "transfer" { "transfer" } else { "cash" }]).await?;
            }
            json!({})
        }

        // Ödənişlər, borclar
        "POST /api/payments" => {
            let (amount, cu) = (money(at(b, "amount")), at(b, "client_uuid"));
            need(amount > 0.0, "Məbləğ səhvdir")?;
            need(!truthy(cu) || is_uuid(cu), "client_uuid səhvdir")?;
            let cust = num(at(b, "customer_id"));
            need(db.row("SELECT 1 AS x FROM customers WHERE id = $1::bigint", p![cust]).await?.is_some(), "Müştəri tapılmadı")?;
            db.exec("INSERT INTO payments (client_uuid, customer_id, collected_by, amount, method, note)
                     VALUES ($1::uuid,$2::bigint,$3::uuid,$4::numeric,$5,$6) ON CONFLICT (client_uuid) DO NOTHING",
                p![s(cu).filter(|_| truthy(cu)), cust, uid, amount, if at(b, "method") == "transfer" { "transfer" } else { "cash" }, opt_text(at(b, "note"))]).await?;
            json!({})
        }
        "GET /api/debts" => {
            let (zone, drv) = (zone_scope(c.q("zone")), driver_scope(u));
            let wh = format!("c.active AND b.debt > 0 AND ($1::int[] IS NULL OR c.zone_id = ANY($1::int[])) AND {}", mine(2));
            let sum = db.row(&format!("SELECT COALESCE(sum(b.debt), 0) AS total, count(*)::int AS count FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE {wh}"), p![zone.clone(), drv.clone()]).await?;
            let rows = db.rows(&format!(
                "SELECT c.id, c.name, c.phone, c.zone_id, c.last_order_at, b.debt FROM customers c JOIN customer_balance b ON b.customer_id = c.id
                 WHERE {wh} ORDER BY b.debt DESC LIMIT 200"), p![zone, drv]).await?;
            merge(sum, vec![("rows", rows.into())])
        }

        // Kassa və xərclər
        "GET /api/cash" => {
            let sid = if is_admin(u) && is_uuid_s(c.q("staff")) { Some(c.q("staff").to_string()) } else { uid };
            let sum = db.row(
                "SELECT (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = $1::uuid AND method = 'cash')
                      - (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = $1::uuid) AS balance,
                   (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = $1::uuid AND paid_at::date = current_date) AS collected_today,
                   (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = $1::uuid AND spent_at::date = current_date AND category <> 'təhvil') AS spent_today", p![sid.clone()]).await?;
            // Kataloq üçün dövrün bütün hərəkətləri: days yoxdursa 30 gün, "all" — hamısı
            let days = days_back(c);
            let moves = db.rows(
                "SELECT * FROM (
                   SELECT 'in' AS kind, p.id, c.name AS title, p.method AS sub, p.amount, p.paid_at AS at, p.customer_id, p.order_id, COALESCE(p.note, '') AS note,
                          COALESCE(o.address, c.address, '') AS address, NULL::boolean AS photo FROM payments p JOIN customers c ON c.id = p.customer_id LEFT JOIN orders o ON o.id = p.order_id WHERE p.collected_by = $1::uuid
                   UNION ALL
                   SELECT 'out', e.id, e.category, COALESCE(e.note, ''), e.amount, e.spent_at, NULL, NULL, COALESCE(e.note, ''), '',
                          CASE WHEN e.category NOT IN ('təhvil', 'Girov qaytarma') THEN (CASE WHEN EXISTS (SELECT 1 FROM expense_photos x WHERE x.expense_id = e.id) THEN true WHEN e.category !~* 'maaş|avans' THEN false END) END FROM expenses e WHERE e.staff_id = $1::uuid
                 ) m WHERE $2::int IS NULL OR at::date >= current_date - $2::int ORDER BY at DESC LIMIT 3000", p![sid, days.map(|d| d.to_string())]).await?;
            merge(sum, vec![("moves", moves.into())])
        }
        "POST /api/expenses" => {
            let (amount, category, cu) = (money(at(b, "amount")), trimmed(at(b, "category")), at(b, "client_uuid"));
            need(amount > 0.0, "Məbləğ səhvdir")?;
            need(!category.is_empty(), "Kateqoriya seçilməyib")?;
            need(!truthy(cu) || is_uuid(cu), "client_uuid səhvdir")?;
            // Qəbz şəkli xərclə birlikdə gəlir. Köhnə versiyalar şəkilsiz göndərir: xərc itməsin deyə yazılır, siyahıda «qəbz yoxdur» görünür
            let data = Some(text(at(b, "data"))).filter(|d| !d.is_empty());
            if let Some(d) = &data { photo_ok(d)?; }
            let num = |k: &str, max: f64| at(b, k).as_f64().filter(|v| v.abs() <= max);
            let (lat, lng) = match (num("lat", 90.0), num("lng", 180.0)) { (Some(a), Some(o)) => (Some(a), Some(o)), _ => (None, None) };
            let acc = lat.and(num("acc", 1e7)).map(|v| (v.round() as i64).to_string());
            db.exec("WITH e AS (INSERT INTO expenses (client_uuid, staff_id, category, amount, note) VALUES ($1::uuid,$2::uuid,$3,$4::numeric,$5) ON CONFLICT (client_uuid) DO NOTHING RETURNING id)
                     INSERT INTO expense_photos (expense_id, data, lat, lng, acc, taken_at)
                     SELECT id, decode($6, 'base64'), $7::float8, $8::float8, $9::int, LEAST(now(), COALESCE(to_timestamp($10::float8 / 1000), now())) FROM e WHERE $6::text IS NOT NULL",
                p![s(cu).filter(|_| truthy(cu)), uid, category, amount, opt_text(at(b, "note")), data, lat.map(|v| v.to_string()), lng.map(|v| v.to_string()), acc,
                   num("taken_at", 4e12).filter(|v| *v > 1.7e12).map(|v| v.to_string())]).await?;
            json!({})
        }

        // Yazılmış xərcin (və ya təhvilin) düzəlişi və silinməsi — yalnız boss və super admin
        "PUT /api/expenses/:id" => {
            let (amount, category) = (money(at(b, "amount")), trimmed(at(b, "category")));
            need(amount > 0.0 && !category.is_empty(), "Məbləğ və ya kateqoriya səhvdir")?;
            db.exec("UPDATE expenses SET category = $1, amount = $2::numeric, note = $3 WHERE id = $4::bigint", p![category, amount, opt_text(at(b, "note")), &c.id]).await?;
            json!({})
        }
        "GET /api/expenses/:id/photo" => {
            let Some(r) = db.row("SELECT e.staff_id, e.category, e.amount, e.note, e.spent_at, s.name AS staff, encode(x.data, 'base64') AS data, x.lat, x.lng, x.acc, x.taken_at
                FROM expenses e JOIN expense_photos x ON x.expense_id = e.id LEFT JOIN staff s ON s.id = e.staff_id WHERE e.id = $1::bigint", p![&c.id]).await? else { return err(404, "Qəbz yoxdur"); };
            if !is_admin(u) && r["staff_id"] != u["id"] { return err(403, "Bu xərc sizə aid deyil"); }
            r
        }
        // Bütün işçilərin xərcləri qəbzi və yeri ilə (təhvil və avtomatik girov qaytarma xərc sayılmır)
        "GET /api/receipts" => db.rows(
            "SELECT e.id, e.category, e.amount, COALESCE(e.note, '') AS note, e.spent_at, s.name AS staff, CASE WHEN x.expense_id IS NOT NULL THEN true WHEN e.category !~* 'maaş|avans' THEN false END AS photo, x.lat, x.lng, x.acc, x.taken_at
             FROM expenses e LEFT JOIN expense_photos x ON x.expense_id = e.id LEFT JOIN staff s ON s.id = e.staff_id
             WHERE e.category NOT IN ('təhvil', 'Girov qaytarma') AND ($1::int IS NULL OR e.spent_at::date >= current_date - $1::int) ORDER BY e.spent_at DESC LIMIT 1000",
            p![days_back(c).map(|d| d.to_string())]).await?.into(),
        "DELETE /api/expenses/:id" => { db.exec("DELETE FROM expenses WHERE id = $1::bigint", p![&c.id]).await?; json!({}) }

        "POST /api/expense-templates" => {
            let (category, amount) = (trimmed(at(b, "category")), money_or0(at(b, "amount")));
            need(!category.is_empty() && category != "təhvil" && category.chars().count() <= 30, "Kateqoriya seçilməyib")?;
            need((0.0..100000.0).contains(&amount), "Məbləğ səhvdir")?;
            need(db.row("SELECT 1 AS x FROM expense_templates HAVING count(*) >= 50", p![]).await?.is_none(), "Şablon çoxdur, əvvəl köhnəsini silin")?;
            db.row("INSERT INTO expense_templates (category, amount, note, staff_id) VALUES ($1,$2::numeric,$3,$4::uuid) RETURNING id",
                p![category, Some(amount).filter(|a| *a > 0.0).map(|a| format!("{a:.2}")), opt_text(at(b, "note")), uid]).await?.unwrap_or(Value::Null)
        }
        "DELETE /api/expense-templates/:id" => { // öz şablonunu hər kəs, hamısını boss və super admin silir
            let n = db.row("DELETE FROM expense_templates WHERE id = $1::int AND ($2::bool OR staff_id = $3::uuid) RETURNING id", p![&c.id, is_admin(u), uid]).await?;
            if n.is_none() { return err(403, "Bu şablonu yalnız onu yaradan və ya boss silə bilər"); }
            json!({})
        }

        // Anbar. Qalıq = qəbul və düzəlişlərin cəmi − həmin məhsulun ilk qəbulundan sonra tamamlanmış satışlar
        // (ayrıca sayğac saxlanmır: sifariş ləğv olunanda və ya silinəndə qalıq özü düzəlir) − sürücülərin götürüb hələ satmadığı.
        // Götürmə (load) yazılan sürücüdə qalıq satışda yox, götürəndə azalır; yazılmayan sürücüdə əvvəlki kimi satışda.
        "GET /api/stock" => {
            let days = fmt(or(num_s(c.q("days")), 0.0).clamp(0.0, 365.0)); // boş bidon cədvəlinin dövrü; 0 = bu gün
            // v: sürücünün maşınında olan dolu bidon = götürdüyü − ilk qeydin günündən bəri satdığı
            const VAN: &str = "v AS (SELECT l.driver_id, l.product_id, l.n - COALESCE((SELECT sum(i.qty) FROM order_items i JOIN orders o ON o.id = i.order_id
                                 WHERE i.product_id = l.product_id AND o.driver_id = l.driver_id AND o.status = 'completed' AND o.completed_at::date >= l.since), 0) AS van
                               FROM (SELECT driver_id, product_id, -sum(qty) AS n, min(created_at)::date AS since FROM stock_moves WHERE kind = 'load' GROUP BY 1, 2) l)";
            let products = db.rows(&format!(
                "WITH {VAN}, s AS (SELECT product_id, sum(qty) AS n, min(created_at) AS since FROM stock_moves WHERE kind <> 'load' AND product_id IS NOT NULL GROUP BY 1)
                 SELECT p.id, p.name, s.n IS NOT NULL AS tracked,
                   (COALESCE(s.n, 0)
                    - COALESCE((SELECT sum(i.qty) FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.product_id = p.id AND o.status = 'completed' AND o.completed_at >= s.since), 0)
                    - COALESCE((SELECT sum(GREATEST(v.van, 0)) FROM v WHERE v.product_id = p.id), 0))::int AS stock
                 FROM products p LEFT JOIN s ON s.product_id = p.id WHERE p.active ORDER BY p.id"), p![]).await?;
            // loads: hər sürücünün seçilmiş dövrdə götürdüyü və satdığı dolu bidon; van = null — götürmə hələ yazılmayıb
            let loads = db.rows(&format!(
                "WITH {VAN} SELECT d.id, d.name,
                   COALESCE((SELECT -sum(m.qty) FROM stock_moves m WHERE m.kind = 'load' AND m.driver_id = d.id AND m.created_at::date >= current_date - $1::int), 0)::int AS taken,
                   COALESCE((SELECT sum(i.qty) FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
                             WHERE p.is_canister AND o.driver_id = d.id AND o.status = 'completed' AND o.completed_at::date >= current_date - $1::int), 0)::int AS sold,
                   (SELECT sum(v.van)::int FROM v WHERE v.driver_id = d.id) AS van
                 FROM staff d WHERE (d.role = 'driver' AND d.active) OR EXISTS (SELECT 1 FROM v WHERE v.driver_id = d.id AND v.van <> 0) ORDER BY d.name"), p![days.clone()]).await?;
            // collected/handed — seçilmiş dövr üzrə, left — bütün dövr üzrə təhvil verilməmiş (maşında qalan) boş bidon.
            // Sürücüsü olmayan sətir (id = null): sürücü təyin edilməmiş satışlarda qaytarılan bidonlar.
            let drivers = db.rows(
                "WITH o AS (SELECT driver_id, sum(returned) AS total, sum(returned) FILTER (WHERE completed_at::date >= current_date - $1::int) AS n FROM orders WHERE status = 'completed' AND returned > 0 GROUP BY 1),
                      m AS (SELECT driver_id, sum(qty) AS total, sum(qty) FILTER (WHERE created_at::date >= current_date - $1::int) AS n FROM stock_moves WHERE kind = 'empties' AND qty > 0 GROUP BY 1),
                      w AS (SELECT id, name FROM staff WHERE role = 'driver' AND active UNION SELECT s.id, s.name FROM staff s JOIN o ON o.driver_id = s.id UNION SELECT NULL, 'Sürücüsüz satışlar' FROM o WHERE driver_id IS NULL)
                 SELECT w.id, w.name, COALESCE(o.n, 0)::int AS collected, COALESCE(m.n, 0)::int AS handed, (COALESCE(o.total, 0) - COALESCE(m.total, 0))::int AS left
                 FROM w LEFT JOIN o ON o.driver_id IS NOT DISTINCT FROM w.id LEFT JOIN m ON m.driver_id IS NOT DISTINCT FROM w.id ORDER BY w.id IS NULL, w.name", p![days]).await?;
            let moves = db.rows(
                "SELECT m.id, m.kind, m.qty, COALESCE(m.note, '') AS note, m.created_at, p.name AS product, d.name AS driver, s.name AS staff
                 FROM stock_moves m LEFT JOIN products p ON p.id = m.product_id LEFT JOIN staff d ON d.id = m.driver_id LEFT JOIN staff s ON s.id = m.staff_id
                 ORDER BY m.created_at DESC, m.id DESC LIMIT 60", p![]).await?;
            let empties = db.row("SELECT COALESCE(sum(qty), 0)::int AS n FROM stock_moves WHERE product_id IS NULL", p![]).await?.map(|r| r["n"].clone()).unwrap_or(json!(0));
            let out = db.row("SELECT COALESCE(sum(canister_count), 0)::int AS n FROM customers WHERE active", p![]).await?.map(|r| r["n"].clone()).unwrap_or(json!(0));
            json!({ "products": products, "drivers": drivers, "loads": loads, "moves": moves, "empties": empties, "at_customers": out })
        }
        // in — mal qəbulu (+); adjust — sayım düzəlişi (±, yalnız admin); empties — boş bidon: + sürücünün təhvil verdiyi
        // (driver_id boş ola bilər: sürücüsüz satış), − zavoda/doluma göndərilən. Məhsulsuz adjust (empties: true) — boş bidonun sayım düzəlişi.
        // load — sürücünün satış üçün götürdüyü dolu bidon (−) və satılmayıb qaytardığı (+)
        "POST /api/stock" => {
            let (kind, qty, cu) = (text(at(b, "kind")), parse_int(at(b, "qty")).unwrap_or(0), at(b, "client_uuid"));
            need(!truthy(cu) || is_uuid(cu), "client_uuid səhvdir")?;
            need(qty != 0 && qty.abs() < 100000 && (qty > 0 || kind == "adjust" || kind == "load" || (kind == "empties" && !truthy(at(b, "driver_id")))), "Say səhvdir")?;
            let (product, driver) = match kind.as_str() {
                "in" | "adjust" => {
                    if kind == "adjust" && !is_admin(u) { return err(403, "Düzəlişi yalnız boss və super admin edir"); }
                    if kind == "adjust" && truthy(at(b, "empties")) { (None, None) } else {
                    need(db.row("SELECT 1 AS x FROM products WHERE id = $1::int", p![num(at(b, "product_id"))]).await?.is_some(), "Məhsul seçilməyib")?;
                    (Some(fmt(num(at(b, "product_id")))), None) }
                }
                "load" => {
                    let drv = at(b, "driver_id");
                    need(is_uuid(drv) && db.row("SELECT 1 AS x FROM staff WHERE id = $1::uuid", p![s(drv)]).await?.is_some(), "Sürücü seçilməyib")?;
                    need(db.row("SELECT 1 AS x FROM products WHERE id = $1::int", p![num(at(b, "product_id"))]).await?.is_some(), "Məhsul seçilməyib")?;
                    (Some(fmt(num(at(b, "product_id")))), s(drv))
                }
                "empties" => {
                    let drv = at(b, "driver_id");
                    need(!truthy(drv) || is_uuid(drv), "Sürücü səhvdir")?;
                    if qty < 0 {
                        let have = db.row("SELECT COALESCE(sum(qty), 0)::int AS n FROM stock_moves WHERE product_id IS NULL", p![]).await?.map(|r| num(&r["n"])).unwrap_or(0.0);
                        need(have + qty as f64 >= 0.0, "Anbarda bu qədər boş bidon yoxdur")?;
                    }
                    (None, s(drv).filter(|_| truthy(drv)))
                }
                _ => return err(400, "Növ səhvdir"),
            };
            db.exec("INSERT INTO stock_moves (client_uuid, kind, product_id, driver_id, qty, note, staff_id)
                     VALUES ($1::uuid,$2,$3::int,$4::uuid,$5::int,$6,$7::uuid) ON CONFLICT (client_uuid) DO NOTHING",
                p![s(cu).filter(|_| truthy(cu)), kind, product, driver, qty, opt_text(at(b, "note")), uid]).await?;
            json!({})
        }
        "DELETE /api/stock/:id" => { db.exec("DELETE FROM stock_moves WHERE id = $1::bigint", p![&c.id]).await?; json!({}) }

        "GET /api/site/customers" => site(app, false, "customers", c).await?,
        "POST /api/site/followup/:id" => { need(c.id.chars().all(|x| x.is_ascii_digit()), "Müştəri səhvdir")?; site(app, true, &format!("customers/{}/followup", c.id), c).await? }
        "GET /api/site/content" => site(app, false, "site", c).await?,
        "POST /api/site/content" => site(app, true, "site", c).await?,

        // Zəng mərkəzi
        "GET /api/calls/next" => {
            let st = settings(db).await?;
            // Başqa satıcıya son 10 dəqiqədə verilən müştəri ötürülür (ikisi eyni adama zəng etməsin)
            let me = text(&u["id"]);
            let locked = { let mut m = app.call_locks.lock().unwrap(); m.retain(|_, (_, at)| now_ms() - *at < 600_000);
                format!("{{{}}}", m.iter().filter(|(_, (who, _))| *who != me).map(|(id, _)| id.to_string()).collect::<Vec<_>>().join(",")) };
            let customer = db.row(&format!(
                "SELECT c.id, c.name, c.phone, c.phone_names, c.address, c.address_url, c.addresses, c.zone_id, c.canister_count, c.last_order_at, b.debt, {PRICES}
                 FROM customers c JOIN customer_balance b ON b.customer_id = c.id
                 WHERE c.active AND COALESCE(c.phone, '') <> ''
                   AND (c.last_order_at IS NULL OR c.last_order_at < now() - make_interval(days => $1::int))
                   AND NOT EXISTS (SELECT 1 FROM calls k WHERE k.customer_id = c.id AND k.created_at > now() - interval '14 days')
                   AND c.id <> ALL($3::bigint[])
                 ORDER BY c.last_order_at ASC NULLS LAST, c.id LIMIT 1 OFFSET $2::int"), p![or(num(at(&st, "inactive_days")), 90.0), or(num_s(c.q("skip")), 0.0), locked]).await?;
            if let Some(id) = customer.as_ref().and_then(|c| c["id"].as_i64()) {
                let mut m = app.call_locks.lock().unwrap();
                m.retain(|_, (who, _)| *who != me); // satıcının əvvəlki (keçdiyi) müştərisi azad olur
                m.insert(id, (me, now_ms()));
            }
            let n = db.row("SELECT count(*)::int AS n FROM calls WHERE staff_id = $1::uuid AND created_at::date = current_date", p![uid]).await?.map(|r| r["n"].clone());
            json!({ "customer": customer, "today": n, "limit": jn(or(num(at(&st, "daily_call_limit")), 30.0)) })
        }
        "POST /api/calls" => {
            let cust = num(at(b, "customer_id"));
            app.call_locks.lock().unwrap().remove(&(cust as i64));
            need(db.row("SELECT 1 AS x FROM customers WHERE id = $1::bigint", p![cust]).await?.is_some(), "Müştəri tapılmadı")?;
            db.exec("INSERT INTO calls (customer_id, staff_id, talked, result, note) VALUES ($1::bigint,$2::uuid,$3::bool,$4,$5)",
                p![cust, uid, truthy(at(b, "talked")), opt_text(at(b, "result")), opt_text(at(b, "note"))]).await?;
            json!({})
        }

        // İcmal və hesabatlar
        "GET /api/dashboard" => {
            let sum = db.row(
                "SELECT (SELECT count(*)::int FROM orders WHERE plan_date = current_date AND status <> 'cancelled') AS orders,
                   (SELECT count(*)::int FROM orders WHERE plan_date = current_date AND status = 'completed') AS completed,
                   (SELECT COALESCE(sum(amount), 0) FROM payments WHERE paid_at::date = current_date) AS revenue,
                   (SELECT COALESCE(sum(debt), 0) FROM customer_balance WHERE debt > 0) AS debt", p![]).await?;
            let week = db.rows(
                "SELECT d::date AS day, COALESCE(sum(o.total_amount), 0) AS sales
                 FROM generate_series(current_date - 6, current_date, interval '1 day') d
                 LEFT JOIN orders o ON o.plan_date = d::date AND o.status = 'completed' GROUP BY d ORDER BY d", p![]).await?;
            let drivers = db.rows(
                "SELECT s.id, s.name, s.zone_id, s.zone_ids, count(o.id)::int AS total, count(o.id) FILTER (WHERE o.status = 'completed')::int AS done
                 FROM staff s LEFT JOIN orders o ON o.driver_id = s.id AND o.plan_date = current_date AND o.status <> 'cancelled'
                 WHERE s.role = 'driver' AND s.active GROUP BY s.id ORDER BY s.name", p![]).await?;
            merge(sum, vec![("week", week.into()), ("drivers", drivers.into())])
        }
        "GET /api/reports" => {
            let p = report_span(c)?;
            let ReportSpan { from, to, a, b, timed, .. } = &p;
            // Saat seçiləndə satış çatdırıldığı vaxta, saatsız — planlandığı günə görə (əvvəlki kimi)
            let day = if *timed { "o.completed_at::date" } else { "o.plan_date" };
            let range = if *timed { format!("o.status = 'completed' AND o.completed_at >= {a} AND o.completed_at < {b}") }
                else { format!("o.status = 'completed' AND o.plan_date BETWEEN DATE '{from}' AND DATE '{to}'") };
            if c.q("format") == "csv" {
                let rows = db.rows(&format!(
                    "SELECT o.id, o.plan_date, c.name, c.phone, COALESCE(s.name, '') AS driver, COALESCE(z.name, '') AS zone, o.total_amount
                     FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN staff s ON s.id = o.driver_id LEFT JOIN zones z ON z.id = o.zone_id
                     WHERE {range} ORDER BY o.plan_date, o.id"), p![]).await?;
                let line = |r: &Value| r.as_object().map(|o| o.values().map(|v| format!("\"{}\"", s(v).unwrap_or_default().replace('"', "\"\""))).collect::<Vec<_>>().join(";")).unwrap_or_default();
                let mut lines = vec!["Satış №;Tarix;Müştəri;Telefon;Sürücü;Zona;Məbləğ".to_string()];
                lines.extend(rows.iter().map(line));
                return Ok(json!({ "csv": format!("\u{feff}{}", lines.join("\r\n")) }));
            }
            let sum = db.row(&format!(
                "SELECT (SELECT COALESCE(sum(total_amount), 0) FROM orders o WHERE {range}) AS sales,
                   (SELECT count(*)::int FROM orders o WHERE {range}) AS orders,
                   (SELECT COALESCE(sum(amount), 0) FROM payments WHERE paid_at >= {a} AND paid_at < {b}) AS collected,
                   (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE spent_at >= {a} AND spent_at < {b} AND category <> 'təhvil') AS expenses,
                   (SELECT count(*)::int FROM customers WHERE created_at >= {a} AND created_at < {b} AND merged_into IS NULL) AS new_customers,
                   (SELECT count(DISTINCT customer_id)::int FROM orders o WHERE {range}) AS buyers"), p![]).await?;
            let by_staff = db.rows(&format!("SELECT COALESCE(s.name, 'Daimi sifariş / saytdan') AS name, count(*)::int AS orders, sum(o.total_amount) AS sales
                 FROM orders o LEFT JOIN staff s ON s.id = o.created_by WHERE {range} GROUP BY 1 ORDER BY 3 DESC"), p![]).await?;
            // Uzun dövr aylar üzrə. Tarixsiz (köhnə versiyanın) sorğusunda qrafik əvvəlki kimi ən çox son 30 gündür
            let by_month = p.asked && (*to - *from).num_days() > 62;
            let start = if p.asked { *from } else { (*from).max(*to - chrono::Duration::days(29)) };
            let unit = if by_month { "month" } else { "day" };
            let series = db.rows(&format!(
                "SELECT d::date AS day, COALESCE(sum(o.total_amount), 0) AS sales
                 FROM generate_series(date_trunc('{unit}', DATE '{start}'), DATE '{to}', interval '1 {unit}') d
                 LEFT JOIN orders o ON date_trunc('{unit}', {day}) = d AND {range} GROUP BY d ORDER BY d"), p![]).await?;
            let by_driver = db.rows(&format!("SELECT COALESCE(s.name, 'Təyin edilməyib') AS name, count(*)::int AS orders, sum(o.total_amount) AS sales
                 FROM orders o LEFT JOIN staff s ON s.id = o.driver_id WHERE {range} GROUP BY 1 ORDER BY 3 DESC"), p![]).await?;
            let by_zone = db.rows(&format!("SELECT COALESCE(z.name, 'Zonasız') AS name, count(*)::int AS orders, sum(o.total_amount) AS sales
                 FROM orders o LEFT JOIN zones z ON z.id = o.zone_id WHERE {range} GROUP BY 1 ORDER BY 3 DESC"), p![]).await?;
            let by_product = db.rows(&format!("SELECT p.name, sum(i.qty)::int AS orders, sum(i.qty * i.unit_price) AS sales
                 FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id WHERE {range} GROUP BY 1 ORDER BY 3 DESC"), p![]).await?;
            merge(sum, vec![("series", series.into()), ("by_month", by_month.into()), ("byDriver", by_driver.into()), ("byZone", by_zone.into()), ("byProduct", by_product.into()), ("byStaff", by_staff.into())])
        }

        // GPS
        "GET /api/gps" => {
            // ponytail: Wialon sorğuları bir kilid altında növbə ilə gedir (mesaj yükləyicisi sessiyada təkdir); çox maşında ayrı sessiyalar
            let mut g = app.gps.lock().await;
            if !g.configured() { return Ok(json!({ "configured": false, "units": [] })); }
            let units = units_for(&mut g, db, u).await?;
            json!({ "configured": true, "units": units, "tiles": g.tiles(), "now": now_ms() / 1000 })
        }
        "GET /api/gps/day" => {
            let mut g = app.gps.lock().await;
            if !g.configured() { return err(400, "Wialon qurulmayıb"); }
            let Some(unit) = units_for(&mut g, db, u).await?.into_iter().find(|x| x["id"] == c.q("unit")) else { return err(404, "Maşın tapılmadı"); };
            let date = if is_date_s(c.q("date")) { c.q("date").to_string() } else { crate::db::today_baku() };
            let day = g.day(&unit, &date).await?;
            json!({ "unit": unit, "date": date, "day": day, "tiles": g.tiles(), "now": now_ms() / 1000 })
        }

        "GET /api/rtc/poll" => rtc_poll(app, c).await,
        "POST /api/rtc/signal" => {
            const TYPES: [&str; 9] = ["invite", "ringing", "accept", "decline", "busy", "offer", "answer", "ice", "end"];
            let (to, kind, call, data) = (at(b, "to"), at(b, "type").as_str().unwrap_or(""), at(b, "call"), b.get("data"));
            if !TYPES.contains(&kind) || !is_uuid_strict(call) || !is_uuid_strict(to) || to == &u["id"] { return err(400, "Siqnal səhvdir"); }
            if data.map(|d| d.to_string().len()).unwrap_or(4) > 20000 { return err(400, "Siqnal çox böyükdür"); }
            let (to, call) = (text(to), s(call));
            if db.row("SELECT 1 AS x FROM staff WHERE id = $1::uuid AND active", p![&to]).await?.is_none() { return err(404, "İşçi tapılmadı"); }
            if kind == "invite" {
                db.exec("INSERT INTO staff_calls (id, from_id, to_id, video) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::bool) ON CONFLICT DO NOTHING",
                    p![call.clone(), uid.clone(), &to, data.is_some_and(|d| truthy(at(d, "video")))]).await?;
            }
            // Tarixçə yalnız zəngin iştirakçıları tərəfindən yenilənir
            let mine = "id = $1::uuid AND $2::uuid IN (from_id, to_id)";
            match kind {
                "accept" => { db.exec(&format!("UPDATE staff_calls SET status = 'answered', answered_at = now() WHERE {mine} AND answered_at IS NULL"), p![call, uid]).await?; }
                "decline" | "busy" => { db.exec(&format!("UPDATE staff_calls SET status = $3, ended_at = now() WHERE {mine} AND answered_at IS NULL"), p![call, uid, if kind == "busy" { "busy" } else { "declined" }]).await?; }
                "end" => { db.exec(&format!("UPDATE staff_calls SET ended_at = now() WHERE {mine} AND ended_at IS NULL"), p![call, uid]).await?; }
                _ => {}
            }
            let online = app.rtc_online(&to);
            if online || kind != "invite" {
                let mut ev = vec![("from", u["id"].clone()), ("name", u["name"].clone()), ("type", json!(kind)), ("call", at(b, "call").clone())];
                if let Some(d) = data { ev.push(("data", d.clone())); }
                ev.push(("at", json!(now_ms())));
                rtc_push(app, &to, obj(ev));
            }
            // Zəngə bir cihazda cavab verildi → eyni hesabın o biri cihazları zəng çalmağı dayandırsın
            if ["accept", "decline"].contains(&kind) {
                let (me, tok, d) = (text(&u["id"]), crate::sha(&c.token)[..16].to_string(), text(at(b, "d")));
                let ev = json!({ "from": u["id"], "name": u["name"], "type": "decline", "call": at(b, "call"), "at": now_ms() });
                for (k, p) in app.rtc.lock().unwrap().iter_mut() {
                    let seg: Vec<&str> = k.split('|').collect();
                    let own = match seg[..] { [_, "bg", t] => t == tok, [_, t, w] => t == tok && (d.is_empty() || w == d), _ => false };
                    if seg[0] == me && !own { p.queue.push(ev.clone()); p.notify.notify_waiters(); }
                }
            }
            json!({ "online": online })
        }
        // Səsli mesaj: işçinin telefonu səsi açıb mətni Azərbaycan dilində oxuyur (1.7.4+ APK, arxa fon xidməti)
        "GET /api/say/staff" => db.rows("SELECT id, name, role FROM staff WHERE active AND NOT deleted ORDER BY name", p![]).await?.into(),
        "POST /api/say" => {
            let (to, msg) = (at(b, "to"), trimmed(at(b, "text")));
            need(is_uuid_strict(to) && !msg.is_empty() && msg.chars().count() <= 500, "Kimə və nə oxunsun? (ən çox 500 simvol)")?;
            let to = text(to);
            if db.row("SELECT 1 AS x FROM staff WHERE id = $1::uuid AND active", p![&to]).await?.is_none() { return err(404, "İşçi tapılmadı"); }
            let online = app.rtc_online(&to);
            rtc_push(app, &to, json!({ "from": u["id"], "name": u["name"], "type": "say", "text": msg, "at": now_ms() }));
            json!({ "online": online })
        }
        // ICE serverləri. TURN_URLS və TURN_SECRET verilibsə (coturn, use-auth-secret) 12 saatlıq müvəqqəti TURN parolu qaytarılır.
        "GET /api/rtc/ice" => {
            let mut ice = vec![json!({ "urls": ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] })];
            if !app.turn_urls.is_empty() && !app.turn_secret.is_empty() {
                use hmac::Mac;
                let username = format!("{}:{}", now_ms() / 1000 + 12 * 3600, text(&u["id"]));
                let mut mac = hmac::Hmac::<sha1::Sha1>::new_from_slice(app.turn_secret.as_bytes()).unwrap();
                mac.update(username.as_bytes());
                let credential = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, mac.finalize().into_bytes());
                ice.push(json!({ "urls": app.turn_urls, "username": username, "credential": credential }));
            }
            json!({ "iceServers": ice })
        }
        "GET /api/rtc/peers" => {
            let mut peers = db.rows("SELECT id, name, role, phone FROM staff WHERE active AND id <> $1::uuid ORDER BY name", p![uid.clone()]).await?;
            for p in peers.iter_mut() { p["online"] = json!(app.rtc_online(p["id"].as_str().unwrap_or(""))); }
            let history = db.rows(
                "SELECT c.id, c.video, c.status, c.created_at, c.from_id = $1::uuid AS outgoing,
                        CASE WHEN c.from_id = $1::uuid THEN c.to_id ELSE c.from_id END AS peer_id, s.name AS peer_name,
                        COALESCE(extract(epoch FROM c.ended_at - c.answered_at), 0)::int AS seconds
                 FROM staff_calls c JOIN staff s ON s.id = CASE WHEN c.from_id = $1::uuid THEN c.to_id ELSE c.from_id END
                 WHERE $1::uuid IN (c.from_id, c.to_id) ORDER BY c.created_at DESC LIMIT 40", p![uid]).await?;
            json!({ "peers": peers, "history": history })
        }

        "GET /api/notifications" => {
            // Hər kəsə yalnız öz bildirişi: sifariş — təyin olunduğu sürücüyə, buraxılmış zəng — zəng edilən adama.
            // Saytdan gələn sifariş heç kimə aid deyil, onu satış icazəsi olanlar görür.
            let orders = db.rows(
                "SELECT o.id, c.name, o.created_at
                 FROM orders o JOIN customers c ON c.id = o.customer_id
                 WHERE o.status <> 'cancelled' AND o.created_at >= now() - interval '3 days'
                   AND o.driver_id = $1::uuid
                 ORDER BY o.created_at DESC, o.id DESC LIMIT 300", p![uid.clone()]).await?;
            let missed = db.rows(
                "SELECT c.id, c.video, c.created_at, s.name
                 FROM staff_calls c JOIN staff s ON s.id = c.from_id
                 WHERE c.to_id = $1::uuid AND c.status = 'missed' AND c.created_at >= now() - interval '14 days'
                   AND (c.ended_at IS NOT NULL OR c.created_at < now() - interval '90 seconds')
                 ORDER BY c.created_at DESC LIMIT 20", p![uid]).await?;
            let requests = if can(u, "orders") { db.rows("SELECT id, name, created_at FROM order_requests WHERE status = 'new' AND created_at >= now() - interval '3 days' ORDER BY created_at DESC LIMIT 50", p![]).await? } else { vec![] };
            let mut items: Vec<Value> = orders.iter().map(|o| { let id = s(&o["id"]).unwrap_or_default();
                json!({ "key": format!("order:{id}"), "kind": "order", "id": o["id"], "label": format!("Sifariş №{id}"), "detail": o["name"], "at": o["created_at"] }) }).collect();
            items.extend(requests.iter().map(|r| json!({ "key": format!("request:{}", text(&r["id"])), "kind": "request", "label": "Saytdan sifariş", "detail": r["name"], "at": r["created_at"] })));
            items.extend(missed.iter().map(|m| json!({ "key": format!("missed:{}", text(&m["id"])), "kind": "missed",
                "label": if truthy(&m["video"]) { "Buraxılmış görüntülü zəng" } else { "Buraxılmış səsli zəng" }, "detail": m["name"], "at": m["created_at"] })));
            items.sort_by(|a, b| b["at"].as_str().cmp(&a["at"].as_str()));
            // siyahı kəsilmir: cihaz "görülmüş"ləri bu siyahıdan tanıyır, kəsiləndə köhnə sifariş yenidən "yeni" kimi bildirilirdi
            json!({ "items": items, "release": app.latest_release(), "work_hours": u["work_hours"] })
        }

        // ── 1.7.0 ──
        "GET /api/audit" => {
            let days = parse_int(&json!(c.q("days"))).unwrap_or(7).clamp(1, 365);
            db.rows("SELECT id, at, staff_name, action, detail FROM audit WHERE at >= now() - make_interval(days => $1::int) ORDER BY at DESC LIMIT 500", p![days.to_string()]).await?.into()
        }
        "GET /api/customers-map" => db.rows(&format!(
            "SELECT c.id, c.name, c.lat, c.lng, c.zone_id, c.canister_count, b.debt, c.last_order_at FROM customers c JOIN customer_balance b ON b.customer_id = c.id
             WHERE c.active AND c.lat IS NOT NULL AND {}", mine(1)), p![driver_scope(u)]).await?.into(),
        "GET /api/customers-dupes" => db.rows(
            "WITH n AS (SELECT id, right(regexp_replace(split_part(phone, ',', 1), '[^0-9]', '', 'g'), 9) AS k FROM customers WHERE active AND COALESCE(phone, '') <> ''),
                  g AS (SELECT k FROM n WHERE length(k) = 9 GROUP BY k HAVING count(*) > 1)
             SELECT n.k, c.id, c.name, c.phone, c.address, c.canister_count, b.debt, c.last_order_at, c.created_at, c.note,
                    (SELECT count(*)::int FROM orders o WHERE o.customer_id = c.id) AS orders
             FROM n JOIN g USING (k) JOIN customers c ON c.id = n.id JOIN customer_balance b ON b.customer_id = c.id ORDER BY n.k, c.id", p![]).await?.into(),
        // İki kart birinə: sifariş, ödəniş, zəng, xüsusi qiymət köçür; telefon, ünvan, bidon və açılış borcu toplanır. İkinci kart passiv qalır (merged_into).
        "POST /api/customers/:id/merge" => {
            let from = num(at(b, "from"));
            need(from > 0.0 && fmt(from) != c.id, "Birləşdiriləcək müştəri seçilməyib")?;
            let get = |id: String| format!("SELECT * FROM customers WHERE id = {}::bigint AND active FOR UPDATE", id.parse::<i64>().unwrap_or(0));
            let (Some(k), Some(f)) = (db.row(&get(c.id.clone()), p![]).await?, db.row(&get(fmt(from)), p![]).await?) else { return err(404, "Müştəri tapılmadı"); };
            let (keep, gone) = (s(&k["id"]), s(&f["id"]));
            let mut phones: Vec<String> = vec![];
            for p in text(&k["phone"]).split(',').chain(text(&f["phone"]).split(',')).map(str::trim).filter(|p| !p.is_empty()) {
                let d: String = p.chars().filter(char::is_ascii_digit).collect();
                if !phones.iter().any(|x| x.chars().filter(char::is_ascii_digit).collect::<String>() == d) { phones.push(p.to_string()); }
            }
            let (ka, fa) = (text(&k["address"]), text(&f["address"]));
            let mut extra: Vec<Value> = k["addresses"].as_array().cloned().unwrap_or_default();
            let main_from_f = ka.trim().is_empty();
            if !fa.trim().is_empty() && !main_from_f && crate::zones::fold(&fa) != crate::zones::fold(&ka) {
                extra.push(json!({ "address": fa, "address_url": text(&f["address_url"]), "zone_id": f["zone_id"] }));
            }
            extra.extend(f["addresses"].as_array().cloned().unwrap_or_default());
            extra.truncate(10);
            let note = [text(&k["note"]), text(&f["note"])].into_iter().filter(|n| !n.trim().is_empty()).collect::<Vec<_>>().join(" · ");
            for t in ["orders", "payments", "calls"] { db.exec(&format!("UPDATE {t} SET customer_id = $1::bigint WHERE customer_id = $2::bigint"), p![keep.clone(), gone.clone()]).await?; }
            db.exec("INSERT INTO customer_prices (customer_id, product_id, price) SELECT $1::bigint, product_id, price FROM customer_prices WHERE customer_id = $2::bigint ON CONFLICT DO NOTHING", p![keep.clone(), gone.clone()]).await?;
            db.exec("DELETE FROM customer_prices WHERE customer_id = $1::bigint", p![gone.clone()]).await?;
            db.exec("UPDATE customers k SET phone = $2, phone_names = f.phone_names || k.phone_names, addresses = $3::jsonb, note = $4, canister_count = k.canister_count + f.canister_count, opening_debt = k.opening_debt + f.opening_debt,
                       last_order_at = GREATEST(k.last_order_at, f.last_order_at), address = CASE WHEN $6::bool THEN f.address ELSE k.address END,
                       address_url = CASE WHEN $6::bool THEN f.address_url ELSE COALESCE(NULLIF(k.address_url, ''), CASE WHEN f.address = k.address THEN f.address_url END) END,
                       zone_id = COALESCE(k.zone_id, f.zone_id), repeat_days = COALESCE(k.repeat_days, f.repeat_days), repeat_qty = COALESCE(k.repeat_qty, f.repeat_qty), updated_at = now()
                     FROM customers f WHERE k.id = $1::bigint AND f.id = $5::bigint",
                p![keep.clone(), phones.join(", "), Value::Array(extra).to_string(), note, gone.clone(), main_from_f]).await?;
            db.exec("UPDATE customers SET active = false, merged_into = $1::bigint, canister_count = 0, opening_debt = 0, repeat_days = NULL, updated_at = now() WHERE id = $2::bigint", p![keep.clone(), gone]).await?;
            refresh_coords(db, keep).await?;
            json!({})
        }
        // Vaxtı çatan müştərilər: son çatdırılan sifariş + adi aralıq (daimi sifariş günü və ya öz sifarişləri arası orta)
        "GET /api/due" => db.rows(
            "WITH s AS (SELECT customer_id, max(plan_date) AS last, (max(plan_date) - min(plan_date))::float8 / NULLIF(count(*) - 1, 0) AS avg
                        FROM orders WHERE status = 'completed' GROUP BY 1)
             SELECT c.id, c.name, c.phone, c.address, c.zone_id, c.canister_count, c.repeat_days, c.repeat_qty, s.last, x.every, s.last + x.every AS due, b.debt
             FROM customers c JOIN s ON s.customer_id = c.id JOIN customer_balance b ON b.customer_id = c.id
             CROSS JOIN LATERAL (SELECT round(COALESCE(c.repeat_days, s.avg))::int AS every) x
             WHERE c.active AND x.every >= 2 AND s.last + x.every <= current_date + $1::int
               AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'pending')
             ORDER BY due, c.name LIMIT 300", p![parse_int(&json!(c.q("days"))).unwrap_or(2).clamp(0, 30).to_string()]).await?.into(),
        // Gün sonu: sürücünün (və ya istənilən işçinin) günü — çatdırma, pul, boş bidon. Admin işçi seçməsə bütün sürücülər.
        "GET /api/dayend" => {
            let day = Some(c.q("date")).filter(|d| is_date_s(d)).map(String::from);
            let ids: Vec<P> = if is_admin(u) && is_uuid_s(c.q("staff")) { vec![Some(c.q("staff").to_string())] }
                else if is_admin(u) { db.rows("SELECT id FROM staff WHERE role = 'driver' AND active AND NOT deleted ORDER BY name", p![]).await?.iter().map(|r| s(&r["id"])).collect() }
                else { vec![uid.clone()] };
            let mut out = vec![];
            for id in ids {
                out.push(db.row(
                    "WITH d AS (SELECT COALESCE($2::date, current_date) AS day)
                     SELECT s.id, s.name, s.role, (SELECT day FROM d) AS day,
                       (SELECT count(*)::int FROM orders WHERE driver_id = s.id AND status = 'completed' AND completed_at::date = (SELECT day FROM d)) AS delivered,
                       (SELECT COALESCE(sum(i.qty), 0)::int FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
                          WHERE p.is_canister AND o.driver_id = s.id AND o.status = 'completed' AND o.completed_at::date = (SELECT day FROM d)) AS full_out,
                       (SELECT COALESCE(sum(returned), 0)::int FROM orders WHERE driver_id = s.id AND status = 'completed' AND completed_at::date = (SELECT day FROM d)) AS empties_in,
                       (SELECT COALESCE(sum(qty), 0)::int FROM stock_moves WHERE kind = 'empties' AND qty > 0 AND driver_id = s.id AND created_at::date = (SELECT day FROM d)) AS empties_handed,
                       (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = s.id AND method = 'cash' AND paid_at::date = (SELECT day FROM d)) AS cash,
                       (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = s.id AND method <> 'cash' AND paid_at::date = (SELECT day FROM d)) AS transfer,
                       (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = s.id AND category <> 'təhvil' AND spent_at::date = (SELECT day FROM d)) AS spent,
                       (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = s.id AND category = 'təhvil' AND spent_at::date = (SELECT day FROM d)) AS handed,
                       (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = s.id AND method = 'cash') - (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = s.id) AS balance,
                       (SELECT count(*)::int FROM orders WHERE driver_id = s.id AND status = 'pending' AND plan_date <= (SELECT day FROM d)) AS pending
                     FROM staff s WHERE s.id = $1::uuid", p![id, day.clone()]).await?);
            }
            out.into_iter().flatten().collect::<Vec<_>>().into()
        }
        "GET /api/orders/:id/photo" | "POST /api/orders/:id/photo" => {
            let Some(o) = db.row("SELECT id, driver_id FROM orders WHERE id = $1::bigint", p![&c.id]).await? else { return err(404, "Sifariş tapılmadı"); };
            if !can(u, "orders") && o["driver_id"] != u["id"] { return err(403, "Bu sifariş sizə aid deyil"); }
            if name.starts_with("GET") {
                db.row("SELECT encode(data, 'base64') AS data, at, (SELECT name FROM staff WHERE id = staff_id) AS staff FROM order_photos WHERE order_id = $1::bigint", p![&c.id]).await?.unwrap_or(json!({}))
            } else {
                let data = text(at(b, "data"));
                photo_ok(&data)?;
                db.exec("INSERT INTO order_photos (order_id, data, staff_id) VALUES ($1::bigint, decode($2, 'base64'), $3::uuid)
                         ON CONFLICT (order_id) DO UPDATE SET data = EXCLUDED.data, staff_id = EXCLUDED.staff_id, at = now()", p![&c.id, data, uid]).await?;
                json!({})
            }
        }
        // Saytdakı onlayn sifariş forması (Node yoxlayıb ötürür) → satıcının siyahısı
        "POST /api/panel/requests" => {
            let (name, phone) = (trimmed(at(b, "name")), norm_phone(&text(at(b, "phone"))));
            let qty = parse_int(at(b, "qty")).unwrap_or(1);
            need(!name.is_empty() && name.chars().count() <= 80 && phone.chars().filter(char::is_ascii_digit).count() >= 9 && (1..=50).contains(&qty), "Sorğu səhvdir")?;
            let addr = trimmed(at(b, "address")).chars().take(300).collect::<String>();
            let note = trimmed(at(b, "note")).chars().take(300).collect::<String>();
            // eyni nömrədən 30 dəqiqə içində təkrar göndəriş (məs. WhatsApp-ı yenidən açanda) yeni sorğu yaratmır
            if let Some(r) = db.row("UPDATE order_requests SET name = $1, address = $3, qty = $4::int, note = $5 WHERE id = (SELECT id FROM order_requests WHERE phone = $2 AND status = 'new' AND created_at > now() - interval '30 minutes' ORDER BY id DESC LIMIT 1) RETURNING id",
                p![name.clone(), phone.clone(), Some(addr.clone()).filter(|x| !x.is_empty()), qty.to_string(), Some(note.clone()).filter(|x| !x.is_empty())]).await? { return Ok(r); }
            db.row("INSERT INTO order_requests (name, phone, address, qty, note) VALUES ($1, $2, $3, $4::int, $5) RETURNING id",
                p![name, phone, Some(addr).filter(|x| !x.is_empty()), qty.to_string(), Some(note).filter(|x| !x.is_empty())]).await?.unwrap_or(Value::Null)
        }
        "POST /api/backup" => {
            let t = hex::encode(random_bytes::<32>());
            app.backup_tokens.lock().unwrap().insert(t.clone(), now_ms() + 300_000);
            json!({ "url": format!("api/backup/file?t={t}") })
        }
        // Girovun qaytarılması: müştəri bidonu qaytarır, pul işçinin kassasından verilir (xərc "Girov qaytarma")
        "POST /api/customers/:id/deposit-refund" => {
            let n = parse_int(at(b, "count")).unwrap_or(0);
            let Some(cu) = db.row("SELECT name, deposit_count FROM customers WHERE id = $1::bigint FOR UPDATE", p![&c.id]).await? else { return err(404, "Müştəri tapılmadı"); };
            need(n >= 1 && n as f64 <= num(&cu["deposit_count"]), &format!("Müştəridə {} girovlu bidon var", num(&cu["deposit_count"])))?;
            let amount = n as f64 * or(num(at(&settings(db).await?, "canister_price")), 15.0);
            db.exec("UPDATE customers SET deposit_count = deposit_count - $1::int, updated_at = now() WHERE id = $2::bigint", p![n.to_string(), &c.id]).await?;
            db.exec("INSERT INTO expenses (staff_id, category, amount, note) VALUES ($1::uuid, 'Girov qaytarma', $2::numeric, $3)",
                p![uid, format!("{amount:.2}"), format!("{} · {n} bidon", text(&cu["name"]))]).await?;
            json!({ "amount": amount })
        }
        "GET /api/requests" => db.rows("SELECT * FROM order_requests WHERE status = 'new' ORDER BY created_at DESC LIMIT 100", p![]).await?.into(),
        "PUT /api/requests/:id" => {
            let st = text(at(b, "status"));
            need(["done", "rejected"].contains(&st.as_str()), "Status səhvdir")?;
            db.exec("UPDATE order_requests SET status = $1, order_id = $2::bigint WHERE id = $3::bigint", p![st, s(at(b, "order_id")).filter(|_| truthy(at(b, "order_id"))), &c.id]).await?;
            json!({})
        }

        // İdarəetmə (yalnız super admin)
        "GET /api/staff" => db.rows("SELECT id, name, login, role, permissions, phone, zone_id, zone_ids, wialon_unit_id, active, work_hours FROM staff WHERE NOT deleted ORDER BY active DESC, role, name", p![]).await?.into(),
        "POST /api/staff" => {
            let f = staff_fields(b)?;
            need(staff_right(u, &f.role), "Bu rolda hesabı yalnız boss yarada bilər")?;
            let pw = text(at(b, "password"));
            need(pw.chars().count() >= 6, "Parol ən azı 6 simvol olmalıdır")?;
            let (salt, hash) = new_pass(&pw);
            db.try_rows("INSERT INTO staff (name, login, pass_hash, pass_salt, role, permissions, phone, zone_id, wialon_unit_id, active, zone_ids, work_hours)
                         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::int,$9,$10::bool,$11::int[],$12) RETURNING id",
                p![f.name, f.login, hash, salt, f.role, f.perms, f.phone, f.zone, f.unit, f.active, f.zones, f.hours]).await.map_err(|e| crate::db::dup(e, "Bu login artıq var"))?.into_iter().next().unwrap_or(Value::Null)
        }
        "PUT /api/staff/:id" => {
            let f = staff_fields(b)?;
            let Some(cur) = db.row("SELECT role FROM staff WHERE id = $1::uuid AND NOT deleted", p![&c.id]).await? else { return err(404, "İşçi tapılmadı"); };
            if u["id"] == c.id.as_str() { need(u["role"] == f.role.as_str() && f.active, "Öz rolunuzu və ya aktivliyinizi dəyişə bilməzsiniz")?; }
            else if !(staff_right(u, cur["role"].as_str().unwrap_or("")) && staff_right(u, &f.role)) { return err(403, "Bu hesabı yalnız boss dəyişə bilər"); }
            let active = f.active;
            db.try_exec("UPDATE staff SET name=$1, login=CASE WHEN login LIKE 'sayt:%' THEN login ELSE $2 END, role=$3, permissions=$4::jsonb, phone=$5, zone_id=$6::int, wialon_unit_id=$7, active=$8::bool, zone_ids=$10::int[], work_hours=$11 WHERE id=$9::uuid",
                p![f.name, f.login, f.role, f.perms, f.phone, f.zone, f.unit, f.active, &c.id, f.zones, f.hours]).await.map_err(|e| crate::db::dup(e, "Bu login artıq var"))?;
            if truthy(at(b, "password")) {
                let pw = text(at(b, "password"));
                need(pw.chars().count() >= 6, "Parol ən azı 6 simvol olmalıdır")?;
                let (salt, hash) = new_pass(&pw);
                db.exec("UPDATE staff SET pass_hash=$1, pass_salt=$2 WHERE id=$3::uuid", p![hash, salt, &c.id]).await?;
                db.exec("DELETE FROM sessions WHERE staff_id = $1::uuid AND staff_id <> $2::uuid", p![&c.id, uid]).await?; // parol dəyişdi → köhnə girişlər bağlanır
            }
            if !active { db.exec("DELETE FROM sessions WHERE staff_id = $1::uuid", p![&c.id]).await?; }
            json!({})
        }
        // Silinən hesab bazada qalır (sifariş, ödəniş və zəng tarixçəsi onun adına bağlıdır), amma siyahılardan çıxır və girə bilmir.
        "DELETE /api/staff/:id" => {
            let Some(cur) = db.row("SELECT role FROM staff WHERE id = $1::uuid AND NOT deleted", p![&c.id]).await? else { return Ok(json!({})); };
            need(u["id"] != c.id.as_str(), "Öz hesabınızı silə bilməzsiniz")?;
            if !staff_right(u, cur["role"].as_str().unwrap_or("")) { return err(403, "Bu hesabı yalnız boss silə bilər"); }
            db.exec("UPDATE staff SET deleted = true, active = false, login = login || '#' || left(id::text, 8), wialon_unit_id = NULL WHERE id = $1::uuid", p![&c.id]).await?;
            db.exec("DELETE FROM sessions WHERE staff_id = $1::uuid", p![&c.id]).await?;
            db.exec("UPDATE orders SET driver_id = NULL WHERE driver_id = $1::uuid AND status = 'pending'", p![&c.id]).await?; // gözləyən sifarişləri yenidən təyin etmək olsun
            json!({})
        }
        "POST /api/zones" => {
            let name = trimmed(at(b, "name"));
            need(!name.is_empty(), "Ad boş ola bilməz")?;
            db.row("INSERT INTO zones (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET active = true RETURNING id", p![name]).await?.unwrap_or(Value::Null)
        }
        "PUT /api/zones/:id" => {
            let name = trimmed(at(b, "name"));
            need(!name.is_empty(), "Ad boş ola bilməz")?;
            db.exec("UPDATE zones SET name=$1, active=$2::bool WHERE id=$3::int", p![name, at(b, "active") != &json!(false), &c.id]).await?;
            json!({})
        }
        "POST /api/products" => db.row("INSERT INTO products (name, price, is_canister, active) VALUES ($1,$2::numeric,$3::bool,$4::bool) RETURNING id", product_fields(b)?).await?.unwrap_or(Value::Null),
        "PUT /api/products/:id" => {
            let mut f = product_fields(b)?;
            f.push(Some(c.id.clone()));
            db.exec("UPDATE products SET name=$1, price=$2::numeric, is_canister=$3::bool, active=$4::bool WHERE id=$5::int", f).await?;
            json!({})
        }
        "PUT /api/settings" => {
            if let Some(cats) = b.get("expense_cats").and_then(Value::as_array) { // xərc kateqoriyaları (çiplər)
                let cats: Vec<String> = cats.iter().map(trimmed).filter(|x| !x.is_empty() && x != "təhvil").collect();
                need(!cats.is_empty() && cats.len() <= 30 && cats.iter().all(|x| x.chars().count() <= 30), "Kateqoriya siyahısı səhvdir")?;
                db.exec("INSERT INTO settings (key, value) VALUES ('expense_cats', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = $1::jsonb", p![json!(cats).to_string()]).await?;
            }
            for k in ["canister_price", "daily_call_limit", "inactive_days"] {
                let Some(raw) = b.get(k) else { continue; };
                let v = parse_float(raw);
                need(v >= 0.0 && v < 100000.0, "Dəyər səhvdir")?;
                db.exec("INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb", p![k, v]).await?;
            }
            json!({})
        }

        // Tətbiq yeniləməsi
        "GET /api/app/version" => app.latest_release(),
        _ => return err(404, "Tapılmadı"),
    })
}

/// Boss yoxdursa ən köhnə aktiv super admin boss olur (təkrar işlədilə bilər).
const BOSS_SQL: &str = "UPDATE staff SET role = 'boss' WHERE NOT EXISTS (SELECT 1 FROM staff WHERE role = 'boss' AND NOT deleted)
    AND id = (SELECT id FROM staff WHERE role = 'super' AND active AND NOT deleted ORDER BY created_at LIMIT 1)";

// ── Əmrlər: --init (sxem + ilkin məlumat), --create-admin, --set-password, --set-admin, --rezone, --migrate-customers ──
pub async fn cli(pool: &sqlx::PgPool, args: &[String]) -> Result<(), String> {
    let mut db = Db::Pool(pool.clone());
    let e = |x: E| x.msg;
    let stdin = || std::io::read_to_string(std::io::stdin()).unwrap_or_default();
    match args[1].as_str() {
        "--init" => {
            sqlx::raw_sql(include_str!("../schema.sql")).execute(pool).await.map_err(|x| x.to_string())?;
            for z in ["Binəqədi", "Nərimanov", "Nəsimi", "Nizami", "Sabunçu", "Səbail", "Suraxanı", "Xətai", "Xəzər", "Yasamal", "Qaradağ", "Abşeron", "Xırdalan", "Sumqayıt"] {
                db.exec("INSERT INTO zones (name) VALUES ($1) ON CONFLICT DO NOTHING", p![z]).await.map_err(e)?;
            }
            db.exec("INSERT INTO products (name, price) VALUES ('Su 19 lt', 7) ON CONFLICT DO NOTHING", p![]).await.map_err(e)?;
            for t in ["customers", "staff"] { // mövcud nömrələr +994… şəklinə (təkrar işlədilə bilər)
                for r in db.rows(&format!("SELECT id::text AS id, phone FROM {t} WHERE COALESCE(phone, '') <> ''"), p![]).await.map_err(e)? {
                    let (old, new) = (text(&r["phone"]), norm_phone(&text(&r["phone"])));
                    if old != new { db.exec(&format!("UPDATE {t} SET phone = $1 WHERE id::text = $2"), p![new, s(&r["id"])]).await.map_err(e)?; }
                }
            }
            db.exec(BOSS_SQL, p![]).await.map_err(e)?;
            println!("init ok");
        }
        "--fill-zones" => { // zonasız müştərilər: əvvəl koordinatlar, sonra hamısının zonası birlikdə hesablanıb yazılır
            println!("koordinat: {}", backfill_coords(&mut db).await.map_err(e)?);
            let rows = db.rows("SELECT id, COALESCE(address, '') AS a, COALESCE(address_url, '') AS u FROM customers WHERE active AND zone_id IS NULL", p![]).await.map_err(e)?;
            let mut found = vec![];
            for r in &rows { if let Some(z) = detect_zone(&mut db, &text(&r["a"]), &text(&r["u"])).await.map_err(e)? { found.push((z, s(&r["id"]))); } }
            for (z, id) in &found { db.exec("UPDATE customers SET zone_id = $1::int WHERE id = $2::bigint AND zone_id IS NULL", p![*z, id.clone()]).await.map_err(e)?; }
            println!("zona tapıldı: {} / {}", found.len(), rows.len());
        }
        "--rezone" => { // zonasız müştərilərə ünvandan zona tap
            let mut n = 0;
            for c in db.rows("SELECT id, address FROM customers WHERE zone_id IS NULL", p![]).await.map_err(e)? {
                if let Some(z) = detect_zone(&mut db, c["address"].as_str().unwrap_or(""), "").await.map_err(e)? {
                    db.exec("UPDATE customers SET zone_id = $1::int WHERE id = $2::bigint", p![z, s(&c["id"])]).await.map_err(e)?;
                    n += 1;
                }
            }
            println!("zona tapıldı: {n}");
        }
        "--set-password" => { // parol stdin-dən oxunur: set-password.sh <login>
            let (input, login) = (stdin(), args.get(2).cloned().unwrap_or_default());
            let password = input.strip_suffix('\n').map(|x| x.strip_suffix('\r').unwrap_or(x)).unwrap_or(&input);
            if password.chars().count() < 6 { return Err("Parol ən azı 6 simvol olmalıdır".into()); }
            let (salt, hash) = new_pass(password);
            let Some(r) = db.row("UPDATE staff SET pass_hash = $1, pass_salt = $2 WHERE lower(login) = lower($3) RETURNING id", p![hash, salt, &login]).await.map_err(e)? else { return Err(format!("Belə login yoxdur: {login}")); };
            db.exec("DELETE FROM sessions WHERE staff_id = $1::uuid", p![s(&r["id"])]).await.map_err(e)?;
            println!("Parol dəyişdirildi: {login}");
        }
        "--set-admin" => { // stdin: 1-ci sətir yeni login, 2-ci sətir yeni parol → ilk super adminə yazılır
            let input = stdin();
            let mut lines = input.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l));
            let (login, password) = (lines.next().unwrap_or("").trim(), lines.next().unwrap_or(""));
            if login.is_empty() || password.chars().count() < 6 { return Err("Login boş ola bilməz, parol ən azı 6 simvol olmalıdır".into()); }
            let (salt, hash) = new_pass(password);
            let Some(r) = db.row("UPDATE staff SET login = $1, pass_hash = $2, pass_salt = $3, active = true
                                  WHERE id = (SELECT id FROM staff WHERE role IN ('boss', 'super') AND NOT deleted ORDER BY role, created_at LIMIT 1) RETURNING id", p![login, hash, salt]).await.map_err(e)? else { return Err("Admin yoxdur (--create-admin)".into()); };
            db.exec("DELETE FROM sessions WHERE staff_id = $1::uuid", p![s(&r["id"])]).await.map_err(e)?;
            println!("Super admin yeniləndi: {login}");
        }
        "--create-admin" => {
            let password = base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, random_bytes::<9>());
            let (salt, hash) = new_pass(&password);
            db.exec("INSERT INTO staff (name, login, pass_hash, pass_salt, role) VALUES ('Super admin', 'admin', $1, $2, 'super')
                     ON CONFLICT (login) DO UPDATE SET pass_hash = $1, pass_salt = $2, active = true", p![hash, salt]).await.map_err(e)?;
            db.exec(BOSS_SQL, p![]).await.map_err(e)?;
            println!("login: admin\nparol: {password}");
        }
        // Köhnə xanliqlar customers.json → customers cədvəli. Təkrar işlədilə bilər (yalnız yeni müştəriləri əlavə edir).
        "--migrate-customers" => {
            let file = args.get(2).ok_or("İstifadə: --migrate-customers <customers.json>")?;
            let data: Value = serde_json::from_str(&std::fs::read_to_string(file).map_err(|x| x.to_string())?).map_err(|x| x.to_string())?;
            let src = data["customers"].as_array().cloned().unwrap_or_default();
            let zones: Vec<(i64, String)> = db.rows("SELECT id, name FROM zones", p![]).await.map_err(e)?.iter().map(|z| (z["id"].as_i64().unwrap_or(0), text(&z["name"]))).collect();
            let debt_of = |c: &Value| or(parse_float(at(c, "debt")), 0.0);
            let (mut added, mut zoned) = (0, 0);
            for c in &src {
                let (id, zone) = (text(at(c, "id")), crate::zones::match_zone(&text(at(c, "address")), &zones));
                // id = E-sistem nömrəsi saxlanılır (sürücülər müştərini bu nömrə ilə tanıyır)
                let n = db.exec(
                    "INSERT INTO customers (id, source_id, name, phone, address, address_url, note, zone_id, canister_count, opening_debt, last_order_at, created_at)
                     VALUES ($1::bigint,$1::bigint,$2,$3,$4,$5,$6,$7::int,$8::int,$9::numeric,$10::timestamptz,COALESCE($11::timestamptz, now())) ON CONFLICT DO NOTHING",
                    p![&id, Some(text(at(c, "name"))).filter(|n| !n.is_empty()).unwrap_or(format!("Müştəri {id}")), text(at(c, "phone")), text(at(c, "address")), text(at(c, "address_url")), text(at(c, "note")),
                       zone, parse_int(at(c, "canister_count")).unwrap_or(0).max(0), debt_of(c), opt_text(at(c, "updated_at")), opt_text(at(c, "created_at"))]).await.map_err(e)?;
                if n > 0 { added += 1; if zone.is_some() { zoned += 1; } }
            }
            db.exec("SELECT setval('customers_id_seq', (SELECT COALESCE(max(id), 1) FROM customers))", p![]).await.map_err(e)?;
            let t = db.row("SELECT count(*)::int AS n, COALESCE(sum(opening_debt), 0)::float AS d FROM customers", p![]).await.map_err(e)?.unwrap_or(Value::Null);
            println!("mənbə: {} müştəri, borc cəmi {:.2}", src.len(), src.iter().map(debt_of).sum::<f64>());
            println!("əlavə edildi: {added} (zona tapıldı: {zoned}), bazada: {} müştəri, borc cəmi {:.2}", t["n"], num(&t["d"]));
        }
        // Köhnə admin panelin customer-followup.json faylı → zəng tarixçəsi. Təkrar işlədilə bilər: hər qeyd (və bidon düzəlişi) yalnız bir dəfə yazılır.
        "--import-followups" => {
            let file = args.get(2).ok_or("İstifadə: --import-followups <customer-followup.json>")?;
            let data: Value = serde_json::from_str(&std::fs::read_to_string(file).map_err(|x| x.to_string())?).map_err(|x| x.to_string())?;
            let (added, bidon, missing) = import_followups(&mut db, &data).await.map_err(e)?;
            println!("zəng qeydi əlavə edildi: {added}, bidon düzəlişi: {bidon}, bazada olmayan müştəri: {missing}");
        }
        other => return Err(format!("Naməlum əmr: {other}")),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn phones() {
        assert_eq!(norm_phone("77 123 45 67"), "+994771234567");
        assert_eq!(norm_phone("0771234567, 99450 111 22 33"), "+994771234567, +994501112233");
        assert_eq!(norm_phone("+994 (55) 123-45-67 / 4401234"), "+994551234567, 4401234");
        assert_eq!(norm_phone("+7 900 123 45 67"), "+79001234567");
        assert_eq!(norm_phone(" , "), "");
        assert_eq!(phone_like("050 111 22 33"), "%501112233%");
        assert_eq!(phone_like("+994501112233"), "%501112233%");
        assert_eq!(phone_like("Elmira 5"), "%Elmira 5%");
        assert_eq!(first_url("Waze ilə get: https://waze.com/ul/abc?x=1 çatanda zəng et"), "https://waze.com/ul/abc?x=1");
        assert_eq!(first_url(" Bakı, Nizami 5 "), "Bakı, Nizami 5");
        let (boss, sup) = (json!({ "role": "boss" }), json!({ "role": "super" }));
        assert!(staff_right(&boss, "super") && staff_right(&boss, "driver") && !staff_right(&boss, "boss"));
        assert!(staff_right(&sup, "warehouse") && can(&json!({ "role": "warehouse", "permissions": {} }), "stock") && !can(&json!({ "role": "warehouse", "permissions": {} }), "customers"));
        assert!(staff_right(&sup, "seller") && !staff_right(&sup, "super") && !staff_right(&sup, "boss"));
    }
}

/// Dövr süzgəci: days yoxdursa 30 gün, "all" — hamısı
fn days_back(c: &Ctx) -> Option<i64> { match c.q("days") { "all" => None, "" => Some(30), d => Some(parse_int(&json!(d)).unwrap_or(30).clamp(0, 3650)) } }
/// base64 JPEG (telefon 1280 px-ə kiçildib göndərir)
fn photo_ok(d: &str) -> R<()> {
    need(d.len() > 100 && d.len() < 990_000 && d.bytes().all(|x| x.is_ascii_alphanumeric() || b"+/=".contains(&x)), "Şəkil çox böyükdür və ya səhvdir")
}
/// Dəyişikliklər jurnalı: silinəndən əvvəlki vəziyyət (sifariş — müştəri adı və sətirləri ilə).
pub async fn snapshot(app: &App, name: &str, id: &str) -> Value {
    let sql = match name {
        "DELETE /api/orders/:id" => format!("SELECT to_jsonb(x) AS j FROM ({ORDER_SELECT} WHERE o.id::text = $1) x"),
        "DELETE /api/customers/:id" => "SELECT to_jsonb(t) - 'addresses' AS j FROM customers t WHERE id::text = $1".into(),
        "DELETE /api/stock/:id" => "SELECT to_jsonb(t) AS j FROM stock_moves t WHERE id::text = $1".into(),
        "DELETE /api/expenses/:id" | "PUT /api/expenses/:id" => "SELECT to_jsonb(t) AS j FROM expenses t WHERE id::text = $1".into(),
        "DELETE /api/staff/:id" => "SELECT jsonb_build_object('name', name, 'login', login, 'role', role) AS j FROM staff t WHERE id::text = $1".into(),
        "PUT /api/orders/:id" => "SELECT jsonb_build_object('status', status, 'total_amount', total_amount, 'note', note, 'driver_id', driver_id, 'address', address, 'address_url', address_url) AS j FROM orders t WHERE id::text = $1".into(),
        "PUT /api/customers/:id" => "SELECT jsonb_build_object('name', name, 'phone', phone, 'phone_names', phone_names, 'address', address, 'address_url', address_url, 'canister_count', canister_count, 'zone_id', zone_id) AS j FROM customers t WHERE id::text = $1".into(),
        "PUT /api/products/:id" => "SELECT jsonb_build_object('name', name, 'price', price) AS j FROM products t WHERE id::text = $1".into(),
        _ => return Value::Null,
    };
    Db::Pool(app.pool.clone()).row(&sql, p![id]).await.ok().flatten().map(|r| r["j"].clone()).unwrap_or(Value::Null)
}
pub async fn audit(app: &App, name: &str, c: &Ctx, before: Value) {
    let mut body = c.body.clone();
    if let Some(o) = body.as_object_mut() { for k in ["password", "data", "client_uuid", "pay_uuid"] { o.remove(k); } }
    let mut d = json!({ "id": c.id, "body": body });
    if !before.is_null() { d["before"] = before; }
    let mut d = d.to_string();
    if d.len() > 20000 { d = json!({ "id": c.id, "cut": true }).to_string(); }
    let _ = Db::Pool(app.pool.clone()).exec("INSERT INTO audit (staff_id, staff_name, action, detail) VALUES ($1::uuid, $2, $3, $4::jsonb)",
        p![s(&c.u["id"]), text(&c.u["name"]), name, d]).await;
}
/// Fon işləri: koordinatlar (bir dəfə), köhnə jurnal (1 il), hər 30 dəqiqədə daimi sifarişlər.
pub async fn background(app: Arc<App>) {
    let mut db = Db::Pool(app.pool.clone());
    if let Err(e) = backfill_coords(&mut db).await { eprintln!("koordinat: {}", e.msg); }
    let _ = db.exec("DELETE FROM audit WHERE at < now() - interval '1 year'", p![]).await;
    loop {
        match auto_orders(&app).await { Ok(n) if n > 0 => println!("daimi sifariş: {n}"), Err(e) => eprintln!("daimi sifariş: {}", e.msg), _ => {} }
        tokio::time::sleep(std::time::Duration::from_secs(1800)).await;
    }
}
/// Daimi sifariş: son sifarişdən (istənilən statusda) repeat_days keçib və gözləyən sifariş yoxdursa, bu günə yaradılır.
/// Ləğv edilən sifariş də sayılır — ləğv növbəti dövrə qədər təkrar yaratmır.
async fn auto_orders(app: &App) -> R<usize> {
    let mut db = Db::Tx(app.pool.begin().await?);
    let due = db.rows("SELECT c.id, c.zone_id, c.repeat_qty FROM customers c WHERE c.active AND c.repeat_days > 0 AND c.repeat_qty > 0
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND (o.status = 'pending' OR o.plan_date > current_date - c.repeat_days OR o.created_at > now() - make_interval(days => c.repeat_days)))
        FOR UPDATE OF c SKIP LOCKED", p![]).await?;
    let Some(prod) = db.row("SELECT id, price FROM products WHERE active AND is_canister ORDER BY id LIMIT 1", p![]).await? else { return Ok(0); };
    for cu in &due {
        let price = db.row("SELECT price FROM customer_prices WHERE customer_id = $1::bigint AND product_id = $2::int", p![s(&cu["id"]), s(&prod["id"])]).await?.map(|r| num(&r["price"])).unwrap_or(num(&prod["price"]));
        let qty = parse_int(&cu["repeat_qty"]).unwrap_or(1);
        let driver = match cu["zone_id"].as_i64() { Some(z) => db.row(
            "SELECT s.id FROM staff s LEFT JOIN orders o ON o.driver_id = s.id AND o.plan_date = current_date AND o.status = 'pending'
             WHERE s.role = 'driver' AND s.active AND $1::int = ANY(s.zone_ids) GROUP BY s.id ORDER BY count(o.id), s.name LIMIT 1", p![z]).await?.and_then(|d| s(&d["id"])), None => None };
        let o = db.row("INSERT INTO orders (customer_id, driver_id, zone_id, plan_date, total_amount, note) VALUES ($1::bigint, $2::uuid, $3::int, current_date, $4::numeric, 'Daimi sifariş') RETURNING id",
            p![s(&cu["id"]), driver, s(&cu["zone_id"]), format!("{:.2}", price * qty as f64)]).await?.unwrap_or(Value::Null);
        db.exec("INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1::bigint, $2::int, $3::int, $4::numeric)", p![s(&o["id"]), s(&prod["id"]), qty.to_string(), format!("{price:.2}")]).await?;
    }
    db.commit().await?;
    if !due.is_empty() { app.announce("/api/orders", &Value::Null); }
    Ok(due.len())
}
#[cfg(test)]
mod geo_tests {
    use super::*;
    #[test]
    fn coords_from_links() {
        let (lat, lng) = coords("https://waze.com/ul/htp5b2x7xb?x=1").unwrap();
        assert!((39.0..42.0).contains(&lat) && (48.0..51.0).contains(&lng), "{lat} {lng}");
        assert_eq!(coords("https://www.google.com/maps/place/x/@40.4093,49.8671,17z"), Some((40.4093, 49.8671)));
        assert_eq!(coords("https://maps.google.com/?q=40.38%2C49.85"), Some((40.38, 49.85)));
        assert_eq!(coords("https://maps.app.goo.gl/abc"), None);
        assert_eq!(coords(""), None);
    }
}
