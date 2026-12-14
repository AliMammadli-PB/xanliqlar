//! Köhnə (Node.js) serverin giriş məlumatına münasibəti eyni qalsın deyə JavaScript-in çevirmə qaydaları:
//! cihazlar ədədi bəzən mətn kimi göndərir ("12"), boş sahəni isə null / "" / ümumiyyətlə göndərməməklə bildirir.
use serde_json::Value;

pub static NULL: Value = Value::Null;

/// `body.key` — yoxdursa null.
pub fn at<'a>(v: &'a Value, key: &str) -> &'a Value { v.get(key).unwrap_or(&NULL) }

pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn str_num(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() { return 0.0; }
    if !t.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'+' | b'-' | b'.' | b'e' | b'E')) { return f64::NAN; }
    t.parse().unwrap_or(f64::NAN)
}

/// `+v` (Number(v)).
pub fn num(v: &Value) -> f64 {
    match v {
        Value::Null => 0.0,
        Value::Bool(b) => *b as u8 as f64,
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => str_num(s),
        _ => f64::NAN,
    }
}
pub fn num_s(s: &str) -> f64 { str_num(s) }

/// Ədədin JavaScript-dəki mətn yazılışı (12, 12.5, NaN) — bazaya parametr kimi belə gedir.
pub fn fmt(f: f64) -> String {
    if f.is_nan() { "NaN".into() }
    else if f.is_infinite() { if f > 0.0 { "Infinity".into() } else { "-Infinity".into() } }
    else if f.fract() == 0.0 && f.abs() < 9e15 { format!("{}", f as i64) }
    else { format!("{f}") }
}

/// Ədədi JSON dəyərinə çevirir: tam ədədlər kəsrsiz yazılır (JavaScript kimi).
pub fn jn(f: f64) -> Value {
    if f.is_finite() && f.fract() == 0.0 && f.abs() < 9e15 { Value::from(f as i64) }
    else { serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null) }
}

/// `String(v || '')`.
pub fn text(v: &Value) -> String {
    if !truthy(v) { return String::new(); }
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => fmt(n.as_f64().unwrap_or(f64::NAN)),
        Value::Bool(_) => "true".into(),
        _ => "[object Object]".into(),
    }
}
/// `String(v || '').trim()`.
pub fn trimmed(v: &Value) -> String { text(v).trim().to_string() }
/// `String(v || '').trim() || null`.
pub fn opt_text(v: &Value) -> Option<String> { Some(trimmed(v)).filter(|s| !s.is_empty()) }

fn plain(v: &Value) -> String {
    match v { Value::String(s) => s.clone(), Value::Number(n) => fmt(n.as_f64().unwrap_or(f64::NAN)), _ => String::new() }
}

/// `parseFloat(v)`: əvvəldəki ədəd hissəsi oxunur ("12.5 azn" → 12.5).
pub fn parse_float(v: &Value) -> f64 {
    let s = plain(v);
    let t = s.trim_start();
    let (mut end, mut dot, mut digit) = (0, false, false);
    for (i, b) in t.bytes().enumerate() {
        match b {
            b'+' | b'-' if i == 0 => {}
            b'0'..=b'9' => digit = true,
            b'.' if !dot => dot = true,
            _ => break,
        }
        end = i + 1;
    }
    if !digit { return f64::NAN; }
    t[..end].trim_end_matches('.').parse().unwrap_or(f64::NAN)
}

/// `parseInt(v, 10)`: alınmasa None (NaN).
pub fn parse_int(v: &Value) -> Option<i64> {
    let s = plain(v);
    let t = s.trim_start();
    let mut end = 0;
    for (i, b) in t.bytes().enumerate() {
        if b.is_ascii_digit() || (i == 0 && (b == b'+' || b == b'-')) { end = i + 1; } else { break; }
    }
    t[..end].parse().ok()
}

/// Pul məbləği: 2 onluğa yuvarlaqlaşdırılır; ədəd deyilsə NaN.
pub fn money(v: &Value) -> f64 { ((parse_float(v) * 100.0) + 0.5).floor() / 100.0 }
/// `money(v || 0)`.
pub fn money_or0(v: &Value) -> f64 { if truthy(v) { money(v) } else { 0.0 } }

pub fn is_date(v: &Value) -> bool { v.as_str().is_some_and(is_date_s) }
pub fn is_date_s(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}
/// Köhnə serverdəki sərbəst yoxlama: 36 simvol, yalnız onaltılıq rəqəm və tire.
pub fn is_uuid(v: &Value) -> bool { v.as_str().is_some_and(is_uuid_s) }
pub fn is_uuid_s(s: &str) -> bool { s.len() == 36 && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') }
/// Sərt yoxlama (8-4-4-4-12).
pub fn is_uuid_strict(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.len() == 36 && s.bytes().enumerate().all(|(i, b)| if matches!(i, 8 | 13 | 18 | 23) { b == b'-' } else { b.is_ascii_hexdigit() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn js_rules() {
        assert_eq!(num(&json!("12")), 12.0); assert!(num(&json!("12a")).is_nan()); assert_eq!(num(&json!("")), 0.0); assert!(num(&json!("inf")).is_nan());
        assert_eq!(fmt(12.0), "12"); assert_eq!(fmt(12.5), "12.5"); assert_eq!(fmt(f64::NAN), "NaN");
        assert_eq!(parse_float(&json!("12.5 azn")), 12.5); assert!(parse_float(&json!("x")).is_nan()); assert_eq!(parse_int(&json!("7x")), Some(7)); assert_eq!(parse_int(&json!(null)), None);
        assert_eq!(money(&json!("10.006")), 10.01); assert_eq!(money(&json!("2.5")), 2.5); assert_eq!(money(&json!(7)), 7.0); assert!(money(&json!(null)).is_nan()); assert_eq!(money_or0(&json!(null)), 0.0);
        assert!(is_date(&json!("2026-12-14")) && !is_date(&json!("2026-12-1")) && !is_date(&json!(20261214)));
        assert!(is_uuid(&json!("11111111-1111-4111-8111-111111111111")) && is_uuid_strict(&json!("11111111-1111-4111-8111-111111111111")) && !is_uuid_strict(&json!("111111111111-1111-4111-8111-11111111")));
        assert_eq!(trimmed(&json!("  a ")), "a"); assert_eq!(opt_text(&json!("  ")), None); assert_eq!(text(&json!(5)), "5"); assert_eq!(jn(3.0), json!(3)); assert_eq!(jn(3.5), json!(3.5));
    }
}
