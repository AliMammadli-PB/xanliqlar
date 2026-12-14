//! Wialon GPS: canlı maşın siyahısı və bir maşının bir günü (iz, səfərlər, dayanacaqlar). Yer məlumatı saxlanmır.
use crate::db::{err, E, R};
use crate::js::{at, jn, num, truthy};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

pub struct Gps {
    url: String, pub host: String, token: String, http: reqwest::Client,
    sid: Option<String>, pub gis_sid: Option<String>, pub uid: Value,
    units: Option<(Instant, Vec<Value>)>,
    addr: HashMap<String, String>,          // "lat,lon" (4 onluq ≈ 10 m) → ünvan
    stopped: HashMap<String, (f64, f64, Value)>, // ponytail: yaddaşdadır, server yenidən başlayanda sıfırlanır
    days: HashMap<String, (Instant, Value)>,
}

fn net(e: reqwest::Error) -> E { eprintln!("wialon: {e}"); E { status: 500, msg: "Server xətası".into() } }

impl Gps {
    pub fn new(url: String, token: String) -> Gps {
        let host = url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("").to_string();
        Gps { url, host, token, http: reqwest::Client::new(), sid: None, gis_sid: None, uid: Value::Null, units: None,
            addr: HashMap::new(), stopped: HashMap::new(), days: HashMap::new() }
    }
    pub fn configured(&self) -> bool { !self.token.is_empty() }

    async fn wialon(&self, svc: &str, params: &Value, sid: Option<&str>) -> R<Value> {
        let mut form = vec![("svc", svc.to_string()), ("params", params.to_string())];
        if let Some(s) = sid { form.push(("sid", s.to_string())); }
        let body = form_urlencoded::Serializer::new(String::new()).extend_pairs(form).finish();
        self.http.post(format!("{}/wialon/ajax.html", self.url)).header("Content-Type", "application/x-www-form-urlencoded")
            .body(body).timeout(Duration::from_secs(8)).send().await.map_err(net)?.json().await.map_err(net)
    }

    /// Sessiya ilə Wialon çağırışı: lazım olanda giriş edir, sessiya bitibsə bir dəfə təkrarlayır.
    async fn wcall(&mut self, svc: &str, params: Value) -> R<Value> {
        for _ in 0..2 {
            if self.sid.is_none() {
                let l = self.wialon("token/login", &json!({ "token": self.token }), None).await?;
                let Some(eid) = l.get("eid").and_then(Value::as_str).filter(|s| !s.is_empty()) else { return err(502, "Wialon girişi alınmadı (token yoxlanılsın)"); };
                self.sid = Some(eid.to_string());
                self.gis_sid = l.get("gis_sid").and_then(Value::as_str).map(String::from);
                self.uid = l.pointer("/user/id").cloned().unwrap_or(Value::Null);
            }
            let r = self.wialon(svc, &params, self.sid.as_deref()).await?;
            let code = num(at(&r, "error"));
            if code == 1.0 || code == 8.0 { self.sid = None; continue; } // sessiya bitib → yenidən giriş
            if truthy(at(&r, "error")) { return Err(E { status: 502, msg: format!("Wialon xətası: {}", crate::js::fmt(code)) }); }
            return Ok(r);
        }
        err(502, "Wialon cavab vermədi")
    }

    /// Koordinat → ünvan (Wialon/Gurtam geokoderi). Alınmasa ünvansız davam edir.
    async fn add_addresses(&mut self, items: &mut [Value]) {
        let key = |u: &Value| Some(format!("{:.4},{:.4}", u.get("lat")?.as_f64()?, u.get("lon")?.as_f64()?));
        let missing: Vec<(String, Value)> = items.iter().filter_map(|u| { let k = key(u)?; (!self.addr.contains_key(&k)).then(|| (k, json!({ "lon": u["lon"], "lat": u["lat"] }))) }).collect();
        if !missing.is_empty() {
            if self.addr.len() > 2000 { self.addr.clear(); }
            let coords = Value::Array(missing.iter().map(|m| m.1.clone()).collect()).to_string();
            let url = format!("https://geocode-maps.wialon.com/{}/gis_geocode?coords={}&flags=1255211008&gis_sid={}", self.host,
                percent_encoding::utf8_percent_encode(&coords, percent_encoding::NON_ALPHANUMERIC), self.gis_sid.as_deref().unwrap_or("null"));
            let got = async { self.http.get(url).timeout(Duration::from_secs(6)).send().await?.json::<Value>().await }.await;
            if let Ok(Value::Array(list)) = got {
                for (i, (k, _)) in missing.into_iter().enumerate() {
                    let raw = list.get(i).map(crate::js::text).unwrap_or_default();
                    let parts: Vec<String> = raw.split(',').map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
                    self.addr.insert(k, parts.join(", ").trim().to_string());
                }
            }
        }
        for u in items.iter_mut() {
            if let Some(k) = key(u) { u["address"] = json!(self.addr.get(&k).cloned().unwrap_or_default()); }
        }
    }

    pub async fn units(&mut self) -> R<Vec<Value>> {
        if let Some((at, data)) = &self.units { if at.elapsed() < Duration::from_secs(10) { return Ok(data.clone()); } }
        // bayraqlar: 1 əsas · 8 əlavə sahələr · 1024 son mesaj/mövqe · 4096 sensorlar · 8192 sayğaclar
        let r = self.wcall("core/search_items", json!({
            "spec": { "itemsType": "avl_unit", "propName": "sys_name", "propValueMask": "*", "sortType": "sys_name" },
            "force": 1, "flags": 13321, "from": 0, "to": 0 })).await?;
        let sens_of = |i: &Value, kind: &str| i.get("sens").and_then(Value::as_object).and_then(|s| s.values().find(|z| z.get("t").and_then(Value::as_str) == Some(kind)).cloned());
        let mut units: Vec<Value> = r.get("items").and_then(Value::as_array).cloned().unwrap_or_default().iter().map(|i| {
            let (pos, lmsg) = (at(i, "pos"), at(i, "lmsg"));
            let (ign, volt) = (sens_of(i, "engine operation"), sens_of(i, "voltage"));
            let v = volt.as_ref().and_then(|s| sensor_value(s.get("p").and_then(Value::as_str), lmsg));
            let model = i.get("flds").and_then(Value::as_object).map(|f| f.values().map(|f|
                [at(f, "n"), at(f, "v")].into_iter().filter(|x| truthy(x)).map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect::<Vec<_>>().join(": ")).collect::<Vec<_>>().join(", ")).unwrap_or_default();
            json!({
                "id": i["id"].as_str().map(String::from).unwrap_or_else(|| i["id"].to_string()), "name": i["nm"],
                "lat": pos.get("y"), "lon": pos.get("x"), "speed": pos.get("s").filter(|s| !s.is_null()).cloned().unwrap_or(json!(0)), "course": pos.get("c"), "time": pos.get("t"),
                "sats": pos.get("sc"), "alt": pos.get("z"), "gsm": lmsg.pointer("/p/gsm"),
                "ignition": ign.as_ref().and_then(|s| sensor_value(s.get("p").and_then(Value::as_str), lmsg)).map(jn),
                "ignParam": ign.as_ref().and_then(|s| s.get("p")).filter(|p| truthy(p)),
                "voltage": v.map(|v| jn(fixed(v, 2))),
                "odometer": i.get("cnm"), "engineHours": i.get("cneh").and_then(Value::as_f64).map(|h| jn(h.round())),
                "model": model,
            })
        }).collect();
        for u in units.iter_mut() { // dayanma başlanğıcı: maşın eyni yerdə (≈60 m) sürətsiz ilk dəfə görünəndən
            let id = u["id"].as_str().unwrap_or("").to_string();
            let (Some(lat), Some(lon)) = (u["lat"].as_f64(), u["lon"].as_f64()) else { self.stopped.remove(&id); continue; };
            if num(&u["speed"]) > 3.0 { self.stopped.remove(&id); continue; }
            let moved = self.stopped.get(&id).is_none_or(|s| (s.0 - lat).abs() > 0.0006 || (s.1 - lon).abs() > 0.0008);
            if moved { self.stopped.insert(id.clone(), (lat, lon, u["time"].clone())); }
            u["stopped_since"] = self.stopped[&id].2.clone();
        }
        self.add_addresses(&mut units).await;
        self.units = Some((Instant::now(), units.clone()));
        Ok(units)
    }

    /// Wialon-un öz xəritəsi (Gurtam Maps): kafellər GIS sessiyası ilə açılır; {z} = 17 − zoom.
    pub fn tiles(&self) -> Value {
        match &self.gis_sid {
            Some(g) => json!(format!("https://render-maps.wialon.com/{}/gis_render/{{x}}_{{y}}_{{z}}/{}/tile.png?gis_sid={}", self.host, crate::js::text(&self.uid), g)),
            None => Value::Null,
        }
    }

    /// Bir maşının bir günü: Wialon mesaj tarixçəsindən iz, səfərlər, dayanacaqlar. Bu gün 60 saniyə, keçmiş günlər daimi keşlənir.
    pub async fn day(&mut self, unit: &Value, date: &str) -> R<Value> {
        let id = unit["id"].as_str().unwrap_or("");
        let key = format!("{id}|{date}");
        let now = chrono::Utc::now().timestamp();
        let from = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").ok().map(|d| d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() - 4 * 3600);
        let Some(from) = from.filter(|f| *f <= now) else { return err(400, "Tarix düzgün deyil"); };
        let live = from + 86400 > now;
        if let Some((at, data)) = self.days.get(&key) { if !live || at.elapsed() < Duration::from_secs(60) { return Ok(data.clone()); } }
        let r = self.wcall("messages/load_interval", json!({ "itemId": jn(crate::js::num_s(id)), "timeFrom": from, "timeTo": (from + 86399).min(now), "flags": 1, "flagsMask": 0xFF01, "loadCount": 20000 })).await?;
        let _ = self.wcall("messages/unload", json!({})).await;
        let empty = vec![];
        let mut data = analyze_day(r.get("messages").and_then(Value::as_array).unwrap_or(&empty), unit["ignParam"].as_str(), 300.0, 1.0);
        if let Some(stops) = data.get_mut("stops").and_then(Value::as_array_mut) { let mut s = std::mem::take(stops); self.add_addresses(&mut s).await; *stops = s; }
        if self.days.len() > 200 { self.days.clear(); }
        self.days.insert(key, (Instant::now(), data.clone()));
        Ok(data)
    }
}

/// Sensor dəyəri: parametr "ad" və ya "ad:bit" (bit 1-dən sayılır); in1..in32 mesajın giriş bit maskasından.
pub fn sensor_value(param: Option<&str>, msg: &Value) -> Option<f64> {
    let param = param.filter(|p| !p.is_empty())?;
    if !truthy(msg) { return None; }
    let mut it = param.split(':');
    let (name, bit) = (it.next().unwrap_or(""), it.next().filter(|b| !b.is_empty()));
    let mut v = msg.get("p").and_then(|p| p.get(name)).filter(|x| !x.is_null()).map(num);
    if v.is_none() && name.len() > 2 && name.starts_with("in") && name[2..].bytes().all(|b| b.is_ascii_digit()) {
        if let Some(i) = msg.get("i").filter(|x| !x.is_null()) {
            let shift = name[2..].parse::<u32>().unwrap_or(1).saturating_sub(1) & 31;
            v = Some((((num(i) as i64 as i32) >> shift) & 1) as f64);
        }
    }
    let v = v?;
    Some(match bit { Some(b) => (((v as i64 as i32) >> (b.parse::<u32>().unwrap_or(1).saturating_sub(1) & 31)) & 1) as f64, None => v })
}

struct Pt<'a> { t: f64, y: f64, x: f64, s: f64, raw: &'a Value }
fn km(a: &Pt, b: &Pt) -> f64 {
    let r = |x: f64| x.to_radians();
    let (dy, dx) = (r(b.y - a.y), r(b.x - a.x));
    2.0 * 6371.0 * ((dy / 2.0).sin().powi(2) + r(a.y).cos() * r(b.y).cos() * (dx / 2.0).sin().powi(2)).sqrt().asin()
}
/// JavaScript-in toFixed(n) kimi: onluq yazılışa görə yuvarlaqlaşdırır.
fn fixed(x: f64, n: usize) -> f64 { format!("{x:.n$}").parse().unwrap_or(x) }
fn r1(x: f64) -> f64 { fixed(x, 1) }
fn r5(x: f64) -> f64 { fixed(x, 5) }

/// msgs: [{t, pos:{y,x,s}, p, i}] · min_stay: dayanacaq sayılan minimum müddət (san) · ign_param: alışdırma sensoru.
pub fn analyze_day(msgs: &[Value], ign_param: Option<&str>, min_stay: f64, min_speed: f64) -> Value {
    let mut pts: Vec<Pt> = msgs.iter().filter(|m| truthy(at(m, "pos")) && truthy(at(at(m, "pos"), "y"))).map(|m| {
        let p = &m["pos"];
        Pt { t: num(at(m, "t")), y: num(&p["y"]), x: num(at(p, "x")), s: p.get("s").filter(|s| !s.is_null()).map(num).unwrap_or(f64::NAN), raw: m }
    }).collect();
    pts.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap_or(std::cmp::Ordering::Equal));
    let n = pts.len();
    if n == 0 { return json!({ "km": 0, "maxSpeed": 0, "moveSec": 0, "stopSec": 0, "engineSec": 0, "idleSec": 0, "stops": [], "trips": [], "track": [], "points": 0 }); }
    let still = |p: &Pt| p.s <= min_speed;
    // Dayanacaq: sürətsiz nöqtələr silsiləsi, növbəti hərəkətli nöqtəyədək (siqnal fasilələri də daxil)
    let mut stops: Vec<(f64, f64, f64, f64)> = vec![]; // from, to, lat, lon
    let mut i = 0;
    while i < n {
        if !still(&pts[i]) { i += 1; continue; }
        let mut j = i;
        while j + 1 < n && still(&pts[j + 1]) { j += 1; }
        let to = pts[(j + 1).min(n - 1)].t;
        if to - pts[i].t >= min_stay { stops.push((pts[i].t, to, pts[i].y, pts[i].x)); }
        i = j + 1;
    }
    let in_stop = |t: f64| stops.iter().any(|s| t >= s.0 && t < s.1);
    let (mut dist, mut max_speed, mut engine, mut idle) = (0.0, 0.0f64, 0.0, 0.0);
    for w in pts.windows(2) {
        let (a, b, dt) = (&w[0], &w[1], w[1].t - w[0].t);
        max_speed = max_speed.max(b.s);
        if !(still(a) && still(b)) { dist += km(a, b); } // dayanarkən GPS titrəməsi yola sayılmır
        if ign_param.is_some() && sensor_value(ign_param, a.raw).is_some_and(|v| v != 0.0 && !v.is_nan()) && dt < 1800.0 {
            engine += dt;
            if in_stop(a.t) { idle += dt; }
        }
    }
    // Səfərlər: dayanacaqlar arasındakı hissələr
    let mut edges = vec![pts[0].t];
    for s in &stops { edges.push(s.0); edges.push(s.1); }
    edges.push(pts[n - 1].t);
    let mut trips = vec![];
    for e in edges.chunks(2) {
        let (from, to) = (e[0], e[1]);
        let seg: Vec<&Pt> = pts.iter().filter(|p| p.t >= from && p.t <= to).collect();
        let d: f64 = seg.windows(2).map(|w| km(w[0], w[1])).sum();
        if to - from >= 60.0 && d >= 0.1 {
            trips.push(json!({ "from": jn(from), "to": jn(to), "km": jn(r1(d)), "maxSpeed": jn(seg.iter().map(|p| p.s).fold(f64::NEG_INFINITY, f64::max)) }));
        }
    }
    let stop_sec: f64 = stops.iter().map(|s| s.1 - s.0).sum();
    let move_sec: f64 = trips.iter().map(|t| num(&t["to"]) - num(&t["from"])).sum();
    let step = n.div_ceil(800); // ponytail: iz ən çox 800 nöqtə, daha hamar lazım olsa RDP sadələşdirməsi
    let track: Vec<Value> = pts.iter().enumerate().filter(|(i, _)| i % step == 0 || *i == n - 1)
        .map(|(_, p)| json!([jn(r5(p.y)), jn(r5(p.x)), jn(p.t), jn(p.s)])).collect(); // [enlik, uzunluq, vaxt, sürət]
    json!({ "km": jn(r1(dist)), "maxSpeed": jn(max_speed), "moveSec": jn(move_sec), "stopSec": jn(stop_sec), "engineSec": jn(engine), "idleSec": jn(idle),
        "stops": stops.iter().map(|s| json!({ "from": jn(s.0), "to": jn(s.1), "lat": s.2, "lon": s.3 })).collect::<Vec<_>>(),
        "trips": trips, "track": track, "points": n })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn day() {
        let p = |t: i64, y: f64, x: f64, s: i64, flag: i64| json!({ "t": t, "pos": { "y": y, "x": x, "s": s }, "p": { "state_flag": flag } });
        // 10 dəq dayanıb (mühərrik işlək) → ~1.1 km gedir → 20 dəq dayanır (mühərrik sönülü)
        let msgs = vec![p(0, 40.4, 49.8, 0, 1), p(300, 40.4, 49.8, 0, 1), p(600, 40.4, 49.8, 30, 1), p(660, 40.405, 49.8, 40, 1), p(720, 40.41, 49.8, 0, 0), p(1920, 40.41, 49.8, 0, 0)];
        let d = analyze_day(&msgs, Some("state_flag:1"), 300.0, 1.0);
        let stops = d["stops"].as_array().unwrap();
        assert_eq!(stops.len(), 2);
        assert_eq!(num(&stops[0]["to"]) - num(&stops[0]["from"]), 600.0); assert_eq!(num(&stops[1]["to"]) - num(&stops[1]["from"]), 1200.0);
        assert_eq!(d["trips"].as_array().unwrap().len(), 1);
        assert!(num(&d["km"]) > 1.0 && num(&d["km"]) < 1.3, "km {}", d["km"]);
        assert_eq!(d["maxSpeed"], json!(40)); assert_eq!(d["engineSec"], json!(720)); assert_eq!(d["idleSec"], json!(600));
        assert_eq!(sensor_value(Some("state_flag:2"), &json!({ "p": { "state_flag": 786434 } })), Some(1.0));
        assert_eq!(sensor_value(Some("in2"), &json!({ "p": {}, "i": 2 })), Some(1.0));
        assert_eq!(sensor_value(Some("pwr_int"), &json!({ "p": { "pwr_int": 13.9 } })), Some(13.9));
        assert_eq!(analyze_day(&[], None, 300.0, 1.0)["stops"], json!([]));
    }
}
