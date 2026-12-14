//! Baza qatı. Sorğuların nəticəsini PostgreSQL özü JSON-a çevirir (json_agg), ona görə sütunlar köhnə serverdəki kimi
//! adlanır və tiplər avtomatik düşür. Parametrlər mətn kimi göndərilir; tipi SQL-in özündəki açıq çevirmə ($1::int) müəyyən edir.
use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};

pub type P = Option<String>;

pub trait IntoP { fn p(self) -> P; }
impl IntoP for &str { fn p(self) -> P { Some(self.to_string()) } }
impl IntoP for String { fn p(self) -> P { Some(self) } }
impl IntoP for &String { fn p(self) -> P { Some(self.clone()) } }
impl IntoP for i64 { fn p(self) -> P { Some(self.to_string()) } }
impl IntoP for f64 { fn p(self) -> P { Some(crate::js::fmt(self)) } }
impl IntoP for bool { fn p(self) -> P { Some(self.to_string()) } }
impl<T: IntoP> IntoP for Option<T> { fn p(self) -> P { self.and_then(IntoP::p) } }

/// `p![a, b, c]` → parametr siyahısı.
#[macro_export]
macro_rules! p { ($($x:expr),* $(,)?) => { vec![$($crate::db::IntoP::p($x)),*] }; }

/// HTTP xətası: status və istifadəçiyə göstərilən mətn.
#[derive(Debug)]
pub struct E { pub status: u16, pub msg: String }
pub type R<T> = Result<T, E>;
pub fn err<T>(status: u16, msg: &str) -> R<T> { Err(E { status, msg: msg.to_string() }) }
pub fn need(cond: bool, msg: &str) -> R<()> { if cond { Ok(()) } else { err(400, msg) } }
impl From<sqlx::Error> for E {
    fn from(e: sqlx::Error) -> E {
        let code = e.as_database_error().and_then(|d| d.code().map(|c| c.to_string())).unwrap_or_default();
        if code == "22P02" { return E { status: 400, msg: "Sorğu səhvdir".into() }; } // səhv id / ədəd formatı
        eprintln!("baza xətası: {e}");
        E { status: 500, msg: "Server xətası".into() }
    }
}
/// Unikal açar pozuntusu (23505) → verilən 409 xətası.
pub fn dup(e: sqlx::Error, msg: &str) -> E {
    if e.as_database_error().and_then(|d| d.code().map(|c| c == "23505")).unwrap_or(false) { E { status: 409, msg: msg.into() } } else { e.into() }
}

/// Oxuma sorğuları hovuzdan (hər sorğu üçün bağlantı), dəyişikliklər bir tranzaksiyadan gedir.
pub enum Db { Pool(PgPool), Tx(Transaction<'static, Postgres>) }

impl Db {
    pub async fn try_rows(&mut self, sql: &str, params: Vec<P>) -> Result<Vec<Value>, sqlx::Error> {
        let wrapped = format!("WITH t AS ({sql}) SELECT COALESCE(json_agg(t), '[]'::json)::text FROM t");
        let mut q = sqlx::query_scalar::<_, String>(&wrapped);
        for v in params { q = q.bind(v); }
        let text = match self { Db::Pool(p) => q.fetch_one(&*p).await?, Db::Tx(t) => q.fetch_one(&mut **t).await? };
        let mut v: Value = serde_json::from_str(&text).map_err(|e| sqlx::Error::Decode(Box::new(e)))?;
        fix_times(&mut v);
        Ok(match v { Value::Array(a) => a, _ => vec![] })
    }
    pub async fn rows(&mut self, sql: &str, params: Vec<P>) -> R<Vec<Value>> { Ok(self.try_rows(sql, params).await?) }
    pub async fn row(&mut self, sql: &str, params: Vec<P>) -> R<Option<Value>> { Ok(self.rows(sql, params).await?.into_iter().next()) }
    /// Nəticə qaytarmayan sorğu.
    pub async fn try_exec(&mut self, sql: &str, params: Vec<P>) -> Result<u64, sqlx::Error> {
        let mut q = sqlx::query(sql);
        for v in params { q = q.bind(v); }
        Ok(match self { Db::Pool(p) => q.execute(&*p).await?, Db::Tx(t) => q.execute(&mut **t).await? }.rows_affected())
    }
    pub async fn exec(&mut self, sql: &str, params: Vec<P>) -> R<u64> { Ok(self.try_exec(sql, params).await?) }
    pub async fn commit(self) -> R<()> { if let Db::Tx(t) = self { t.commit().await?; } Ok(()) }
}

/// PostgreSQL vaxtı "2026-12-14T02:00:00.123456+04:00" kimi yazır; tətbiqlər (və köhnə server) UTC, millisaniyə dəqiqliyi
/// ilə "2026-12-13T22:00:00.123Z" gözləyir. Bütün cavabda belə sətirlər çevrilir.
pub fn fix_times(v: &mut Value) {
    match v {
        Value::Array(a) => a.iter_mut().for_each(fix_times),
        Value::Object(o) => o.values_mut().for_each(fix_times),
        Value::String(s) => {
            let b = s.as_bytes();
            if b.len() >= 25 && b.len() <= 35 && b[4] == b'-' && b[10] == b'T' && b[13] == b':' && matches!(b[b.len() - 6], b'+' | b'-') {
                if let Ok(t) = chrono::DateTime::parse_from_rfc3339(s) { *s = iso(t.with_timezone(&chrono::Utc)); }
            }
        }
        _ => {}
    }
}
pub fn iso(t: chrono::DateTime<chrono::Utc>) -> String { t.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string() }
pub fn now_iso() -> String { iso(chrono::Utc::now()) }
pub fn now_ms() -> i64 { chrono::Utc::now().timestamp_millis() }
/// Bakıda bu günün tarixi (UTC+4).
pub fn today_baku() -> String { (chrono::Utc::now() + chrono::Duration::hours(4)).format("%Y-%m-%d").to_string() }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn times() {
        let mut v = serde_json::json!({ "a": "2026-12-14T02:00:00.123456+04:00", "b": ["2026-12-14", "2026-12-14T02:00:00+04:00"], "c": "mətn" });
        fix_times(&mut v);
        assert_eq!(v, serde_json::json!({ "a": "2026-12-13T22:00:00.123Z", "b": ["2026-12-14", "2026-12-13T22:00:00.000Z"], "c": "mətn" }));
    }
}
