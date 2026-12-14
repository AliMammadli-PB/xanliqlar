//! Ünvandan zona tapma. Əvvəl zona adının özü, sonra qəsəbə/metro açar sözləri (uzun açar birinci) yoxlanılır.
//! ponytail: sadə açar söz uyğunluğu; səhv düşən müştərinin zonası əl ilə dəyişdirilir. Geokodlaşdırma lazım olsa sonra.

/// Kiçik hərf (Azərbaycan qaydası: I→ı, İ→i) və diakritikasız yazılış.
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            'I' | 'İ' | 'ı' => out.push('i'),
            _ => for l in c.to_lowercase() {
                out.push(match l { 'ə' => 'e', 'ö' => 'o', 'ü' => 'u', 'ş' => 's', 'ç' => 'c', 'ğ' => 'g', x => x });
            },
        }
    }
    out
}

const ALIASES: &[(&str, &[&str])] = &[
    ("Abşeron", &["masazir", "saray", "novxani", "mehdiabad", "ceyranbatan", "mehemmedli", "hokmeli", "qobu"]),
    ("Xətai", &["hezi aslanov", "hezi", "ehmedli", "gunesli", "nzs", "ag seher"]),
    ("Suraxanı", &["yeni gunesli", "hovsan", "zig", "qaracuxur", "emircan"]),
    ("Nizami", &["neftciler", "xalqlar", "qara qarayev", "qarayev", "kesle", "8-ci km", "8 km"]),
    ("Binəqədi", &["bileceri", "dernegul", "capayev", "resulzade", "azadliq", "9-cu mikrorayon", "9 mkr", "9-cu mkr"]),
    ("Nərimanov", &["genclik"]),
    ("Nəsimi", &["28 may", "ecemi", "kubinka", "4-cu mikrorayon", "4 mkr", "4-cu mkr"]),
    ("Xəzər", &["bine", "merdekan", "buzovna", "suvelan"]),
    ("Sabunçu", &["ramana", "bakixanov", "razin", "rayzin", "zabrat", "mastaga", "mestaga", "balaxani", "bilgeh", "kurdexani"]),
    ("Səbail", &["badamdar", "bayil"]),
    ("Qaradağ", &["lokbatan"]),
];

/// zones: (id, ad) → zona id.
pub fn match_zone(address: &str, zones: &[(i64, String)]) -> Option<i64> {
    let cleaned: String = fold(address).chars().map(|c| if ".,;:()\"/".contains(c) { ' ' } else { c }).collect();
    let a = format!(" {} ", cleaned.split_whitespace().collect::<Vec<_>>().join(" "));
    if let Some(z) = zones.iter().find(|z| a.contains(&fold(&z.1))) { return Some(z.0); }
    let mut keys: Vec<(&str, &str)> = ALIASES.iter().flat_map(|(zone, ks)| ks.iter().map(move |k| (*k, *zone))).collect();
    keys.sort_by(|x, y| y.0.chars().count().cmp(&x.0.chars().count()));
    for (k, zone) in keys {
        if a.contains(&format!(" {k}")) { // söz əvvəlindən uyğunluq
            if let Some(z) = zones.iter().find(|z| z.1 == zone) { return Some(z.0); }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn zones() {
        let z: Vec<(i64, String)> = ALIASES.iter().map(|a| a.0).chain(["Yasamal"]).enumerate().map(|(i, n)| (i as i64 + 1, n.to_string())).collect();
        let zone = |addr: &str| match_zone(addr, &z).and_then(|id| z.iter().find(|x| x.0 == id)).map(|x| x.1.as_str());
        assert_eq!(zone("Nerimanov, Təbriz küç. 14"), Some("Nərimanov"));
        assert_eq!(zone("Yeni Günəşli D massivi"), Some("Suraxanı")); // uzun açar "günəşli"dən əvvəl
        assert_eq!(zone("Günəşli, bina 5"), Some("Xətai"));
        assert_eq!(zone("Yeni Yasamal 2"), Some("Yasamal"));
        assert_eq!(zone("Binə qəs."), Some("Xəzər"));
        assert_eq!(zone("Binəqədi şossesi 12"), Some("Binəqədi"));
        assert_eq!(zone("yaşayış binası 4"), None); // "bina" ≠ "binə"
        assert_eq!(zone("Həzi Aslanov m."), Some("Xətai"));
        assert_eq!(zone("BİNƏQƏDİ, IŞIQLI küç."), Some("Binəqədi"));
        assert_eq!(zone(""), None);
    }
}
