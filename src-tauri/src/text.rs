//! Normalisation et découpage du texte en mots (UAX #29), identiques partout
//! dans l'application : la clé d'un mot est sa forme en minuscules, sans
//! accent tonique (russe), avec l'apostrophe typographique unifiée.

use serde::Serialize;
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;

/// Langues proposées par Milah : toutes celles de la voix naturelle (Supertonic 3), ainsi que le chinois et l’hébreu.
pub const LANGS: &[&str] = &[
    "en", "it", "de", "pt", "ru", "es", "fr", "nl", "sv", "da", "fi", "et", "lv", "lt", "pl", "cs", "sk", "sl", "hr", "hu", "ro", "bg", "uk",
    "el", "tr", "ar", "he", "hi", "id", "vi", "ko", "ja", "zh",
];

/// Langues de la voix naturelle (Supertonic 3) : le chinois et l’hébreu utilisent la voix du système.
pub const VOICE_LANGS: &[&str] = &[
    "en", "it", "de", "pt", "ru", "es", "fr", "nl", "sv", "da", "fi", "et", "lv", "lt", "pl", "cs", "sk", "sl", "hr", "hu", "ro", "bg", "uk",
    "el", "tr", "ar", "hi", "id", "vi", "ko", "ja",
];

/// Langues écrites sans espace entre les mots.
pub fn unspaced(lang: &str) -> bool {
    matches!(lang, "ja" | "zh")
}

/// Idéogramme chinois (hanzi, kanji).
pub fn is_han(c: char) -> bool {
    matches!(c, '\u{4e00}'..='\u{9fff}' | '\u{3400}'..='\u{4dbf}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{2ebef}' | '\u{3007}')
}

/// Clé de recherche d'un mot ou d'une expression (accents aigu et grave retirés).
pub fn normalize(s: &str) -> String {
    normalize_for(s, "")
}

/// Langues où les accents aigu et grave ne distinguent pas les mots (accent
/// tonique des textes russes, ukrainiens, bulgares…) : on les retire de la clé.
/// Les six premières langues de Milah gardent ce comportement pour que leur
/// vocabulaire ne change pas. Ailleurs (vietnamien, grec, tchèque, français…),
/// ces accents font partie du mot : « má », « mà » et « ma » restent distincts.
pub fn strips_accents(lang: &str) -> bool {
    matches!(lang, "" | "en" | "it" | "de" | "pt" | "ru" | "es" | "uk" | "bg")
}

/// Clé d'un mot ou d'une expression dans une langue donnée.
pub fn normalize_for(s: &str, lang: &str) -> String {
    let lower = s.trim().to_lowercase().replace('’', "'");
    let kept: String = if strips_accents(lang) {
        lower.nfd().filter(|c| *c != '\u{0301}' && *c != '\u{0300}').nfc().collect()
    } else if lang == "he" {
        lower.nfd()
            .filter(|c| !matches!(c, '\u{0591}'..='\u{05bd}' | '\u{05bf}' | '\u{05c1}' | '\u{05c2}' | '\u{05c4}' | '\u{05c5}' | '\u{05c7}'))
            .map(|c| match c { '׳' => '\'', '״' => '"', _ => c })
            .nfc()
            .collect()
    } else {
        lower.nfc().collect()
    };
    kept.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[derive(Serialize, Clone, Debug)]
pub struct Token {
    /// texte tel qu'il apparaît
    pub t: String,
    /// vrai si c'est un mot à apprendre
    pub w: bool,
    /// clé normalisée (vide si ce n'est pas un mot)
    pub k: String,
    /// début et fin en unités UTF-16 (compatibles avec les chaînes JavaScript)
    pub s: usize,
    pub e: usize,
}

/// Ponctuation de fin de phrase (latine, grecque « ; », japonaise, hindi, arabe).
pub fn ends_sentence(piece: &str) -> bool {
    piece.contains(|c: char| matches!(c, '.' | '!' | '?' | '…' | ';' | '。' | '！' | '？' | '।' | '؟' | '׃' | '\n'))
}

/// Phrases d'un texte, en indices de jetons [début, fin) ; chacune contient au
/// moins un mot. La ponctuation finale et un guillemet fermant restent avec elle.
pub fn sentences(tokens: &[Token]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut a = 0usize;
    let mut i = 0usize;
    while i < tokens.len() {
        if !tokens[i].w && ends_sentence(&tokens[i].t) {
            let mut b = i + 1;
            while b < tokens.len() && !tokens[b].w && !tokens[b].t.contains('\n') && tokens[b].t.trim().chars().all(|c| "»\"”’)]」".contains(c)) {
                b += 1;
            }
            if tokens[a..b].iter().any(|t| t.w) {
                out.push((a, b));
            }
            a = b;
            i = b;
            continue;
        }
        i += 1;
    }
    if a < tokens.len() && tokens[a..].iter().any(|t| t.w) {
        out.push((a, tokens.len()));
    }
    out
}

fn is_learnable(piece: &str) -> bool {
    piece.chars().any(|c| c.is_alphabetic())
}

/// Langues où l'élision (l'uomo, dell'acqua, d'água) doit être séparée.
fn splits_elision(lang: &str) -> bool {
    matches!(lang, "it" | "fr" | "pt" | "ca")
}

/// Découpe du chinois en mots : jieba, sur son seul dictionnaire (sans le modèle qui
/// devine les mots inconnus, pour que le même texte donne toujours les mêmes mots ;
/// un caractère absent du dictionnaire reste seul). Chargé au premier texte chinois.
fn jieba() -> &'static jieba_rs::Jieba {
    static J: std::sync::OnceLock<jieba_rs::Jieba> = std::sync::OnceLock::new();
    J.get_or_init(jieba_rs::Jieba::new)
}

/// Morceaux de UAX 29 ; en chinois, les idéogrammes (un par morceau) sont regroupés
/// en mots par jieba.
fn pieces<'a>(text: &'a str, lang: &str) -> Vec<&'a str> {
    if lang != "zh" {
        return text.split_word_bounds().collect();
    }
    let mut out = Vec::new();
    // début (en octets) de la suite d'idéogrammes en cours
    let mut run: Option<usize> = None;
    let mut at = 0;
    for piece in text.split_word_bounds() {
        let han = piece.chars().next().is_some_and(is_han);
        if !han {
            if let Some(a) = run.take() {
                out.extend(jieba().cut(&text[a..at], false).into_iter().map(|w| w.word));
            }
            out.push(piece);
        } else if run.is_none() {
            run = Some(at);
        }
        at += piece.len();
    }
    if let Some(a) = run {
        out.extend(jieba().cut(&text[a..at], false).into_iter().map(|w| w.word));
    }
    out
}

pub fn tokenize(text: &str, lang: &str) -> Vec<Token> {
    let mut out = Vec::new();
    let mut utf16_pos = 0usize;
    let push = |piece: &str, out: &mut Vec<Token>, pos: &mut usize| {
        let len16: usize = piece.encode_utf16().count();
        let w = is_learnable(piece);
        out.push(Token {
            t: piece.to_string(),
            w,
            k: if w { normalize_for(piece, lang) } else { String::new() },
            s: *pos,
            e: *pos + len16,
        });
        *pos += len16;
    };
    for piece in pieces(text, lang) {
        // Jieba joins some productive classifier pairs and verb complements.
        // Keep lexical units like 这个, 有人, 一点儿 and 理发师 intact.
        if lang == "zh" && matches!(piece,
            "这家" | "這家" | "那家" | "一家" | "一个" | "一個" | "一张" | "一張" |
            "这张" | "這張" | "那张" | "那張" | "一位" | "一只" | "一隻" | "一条" | "一條" |
            "剪短" | "放低" | "拉长" | "拉長"
        ) {
            let (left, right) = piece.split_at(piece.chars().next().unwrap().len_utf8());
            push(left, &mut out, &mut utf16_pos);
            push(right, &mut out, &mut utf16_pos);
            continue;
        }
        if splits_elision(lang) && is_learnable(piece) {
            if let Some(idx) = piece.find(|c| c == '\'' || c == '’') {
                let (head, rest) = piece.split_at(idx);
                let apos_len = rest.chars().next().map(|c| c.len_utf8()).unwrap_or(1);
                let tail = &rest[apos_len..];
                if !head.is_empty() && head.chars().count() <= 6 && is_learnable(tail) {
                    let head_with_apos = &piece[..idx + apos_len];
                    push(head_with_apos, &mut out, &mut utf16_pos);
                    push(tail, &mut out, &mut utf16_pos);
                    continue;
                }
            }
        }
        push(piece, &mut out, &mut utf16_pos);
    }
    out
}

/// Liste des clés de mots (avec doublons) d'un texte.
pub fn word_keys(text: &str, lang: &str) -> Vec<String> {
    tokenize(text, lang).into_iter().filter(|t| t.w).map(|t| t.k).collect()
}

/// Nombre de mots d'un texte.
pub fn word_count(text: &str, lang: &str) -> usize {
    tokenize(text, lang).iter().filter(|t| t.w).count()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accents_kept_where_they_matter() {
        // vietnamien : les tons distinguent les mots
        let k: Vec<_> = tokenize("má mà ma", "vi").into_iter().filter(|t| t.w).map(|t| t.k).collect();
        assert_eq!(k, ["má", "mà", "ma"]);
        // russe : l'accent tonique des manuels disparaît de la clé
        assert_eq!(normalize_for("до\u{301}м", "ru"), "дом");
        assert_eq!(normalize_for("Πότε", "el"), "πότε");
    }

    #[test]
    fn sentence_split() {
        let t = tokenize("Hello there. How are you? Fine…\nYes", "en");
        let s: Vec<String> = sentences(&t).iter().map(|(a, b)| t[*a..*b].iter().map(|x| x.t.as_str()).collect::<String>().trim().to_string()).collect();
        assert_eq!(s, ["Hello there.", "How are you?", "Fine…", "Yes"]);
        let j = tokenize("毎朝、海を見た。手紙を見つけた。", "ja");
        assert_eq!(sentences(&j).len(), 2);
        let z = tokenize("我们是学生！你呢？", "zh");
        assert_eq!(sentences(&z).len(), 2);
    }

    #[test]
    fn chinese_study_boundaries() {
        let cases = [
            ("这家店的价格比较低", "这 家 店 的 价格 比较 低"),
            ("也有人说", "也 有人 说"),
            ("请把声音放低一点儿", "请 把 声音 放 低 一点儿"),
            ("形容人的身高一般说", "形容 人 的 身高 一般 说"),
            ("这个人很低", "这个 人 很 低"),
            ("但说一个人的声音低", "但 说 一 个 人 的 声音 低"),
            ("或者一张桌子很低", "或者 一 张 桌子 很 低"),
            ("是可以的", "是 可以 的"),
            ("短和长相反", "短 和 长 相反"),
            ("我想把头发剪短一点儿", "我 想 把 头发 剪 短 一点儿"),
            ("理发师问", "理发师 问"),
            ("这么短可以吗", "这么 短 可以 吗"),
        ];
        let actual: Vec<_> = cases.iter().map(|(s, _)| word_keys(s, "zh").join(" ")).collect();
        assert_eq!(actual, cases.map(|(_, expected)| expected));
        let source = "🌿这家店，一个人把头发剪短。";
        let utf16: Vec<_> = source.encode_utf16().collect();
        for token in tokenize(source, "zh") {
            assert_eq!(String::from_utf16(&utf16[token.s..token.e]).unwrap(), token.t);
        }
    }

    #[test]
    fn chinese_words() {
        let keys = |s: &str| tokenize(s, "zh").into_iter().filter(|t| t.w).map(|t| t.k).collect::<Vec<_>>();
        assert_eq!(keys("我们是学生。"), ["我们", "是", "学生"]);
        // chiffres et mots latins à part, positions continues
        let t = tokenize("我有3个iPhone手机，很好。", "zh");
        assert_eq!(t.iter().filter(|t| t.w).map(|t| t.t.as_str()).collect::<Vec<_>>(), ["我", "有", "个", "iPhone", "手机", "很", "好"]);
        assert_eq!(t.iter().map(|t| t.t.as_str()).collect::<String>(), "我有3个iPhone手机，很好。");
        assert!(t.windows(2).all(|w| w[0].e == w[1].s));
        // le japonais reste découpé caractère par caractère
        assert_eq!(tokenize("学生", "ja").iter().filter(|t| t.w).count(), 2);
    }

    #[test]
    fn elision_italian() {
        let t: Vec<_> = tokenize("Dell'acqua e l'uomo.", "it").into_iter().filter(|t| t.w).map(|t| t.k).collect();
        assert_eq!(t, vec!["dell'", "acqua", "e", "l'", "uomo"]);
    }
    #[test]
    fn english_contraction_kept() {
        let t: Vec<_> = tokenize("Don't stop", "en").into_iter().filter(|t| t.w).map(|t| t.k).collect();
        assert_eq!(t, vec!["don't", "stop"]);
    }
    #[test]
    fn russian_stress() {
        assert_eq!(normalize("до\u{301}м"), "дом");
    }
    #[test]
    fn utf16_offsets() {
        let toks = tokenize("Größe 😀 ok", "de");
        let last = toks.last().unwrap();
        assert_eq!(last.t, "ok");
        assert_eq!(last.s, 9);
    }
}
