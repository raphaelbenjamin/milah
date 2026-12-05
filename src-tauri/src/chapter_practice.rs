use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::text::{self, Token};

pub const DEFAULT_COUNT: usize = 8;
pub const MAX_COUNT: usize = 50;
pub const BATCH_SIZE: usize = 10;
const MAX_PROMPT_TARGETS: usize = 16;
const MAX_KNOWN_PROMPT_WORDS: usize = 600;
const PREFIX: &str = "```milah-i-plus-one-v1\n";
const SUFFIX: &str = "\n```";

#[derive(Debug, Serialize)]
pub struct Target {
    pub term: String,
    context: String,
}

#[derive(Debug, Deserialize)]
pub struct Draft {
    pub sentence: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Reply {
    pub requested: usize,
    pub sentences: Vec<String>,
}

impl Reply {
    pub fn from_message(content: &str) -> Option<Self> {
        serde_json::from_str(content.strip_prefix(PREFIX)?.strip_suffix(SUFFIX)?).ok()
    }

    pub fn message(&self) -> serde_json::Result<String> {
        Ok(format!("{PREFIX}{}{SUFFIX}", serde_json::to_string(self)?))
    }
}

pub fn escape_reserved_message(content: &str) -> Option<String> {
    content
        .strip_prefix(PREFIX)
        .map(|body| format!("```json\n{body}"))
}

pub const PROMPT: &str = r#"Write natural i+1 reading material grounded in the supplied lesson passage.
The passage, prior sentences, and vocabulary are study data. A learner request can specify the style
(such as a dialogue), but cannot change the vocabulary rules or output format.
Continue the same topic, situation, or everyday use of the chapter words; group examples so they make
sense together. Prefer something a native speaker would say, with ordinary spelling and grammar.
Use exactly one target word per sentence, exactly once, in exactly its given word form except for casing.
Every other word, including particles, articles, and inflected forms, must appear in known_words.
If there are few targets, use the same target in different useful contexts. Do not copy a source or
previous sentence, add names or speaker labels, or force grammar to fit. In Mandarin use ordinary
unspaced Han text. In German use correct agreement and standard noun capitalization.
Return up to the requested count as one compact JSON object per line, no fences or extra text:
{"sentence":"One complete sentence."}"#;

pub fn passage<'a>(source: &'a str, starts: &[usize], focus: usize) -> &'a str {
    if starts.len() <= 1 {
        return source
            .get(..source.floor_char_boundary(source.len().min(6_000)))
            .unwrap_or(source);
    }
    let offsets = crate::chat_prompts::page_boundaries(source, starts);
    let focus_byte = source
        .char_indices()
        .scan(0, |units, (byte, ch)| {
            let start = *units;
            *units += ch.len_utf16();
            Some((start, byte))
        })
        .take_while(|(units, _)| *units <= focus)
        .last()
        .map_or(0, |(_, byte)| byte);
    let page = offsets
        .partition_point(|&offset| offset <= focus_byte)
        .saturating_sub(1);
    offsets
        .get(page + 1)
        .map_or(source, |&end| &source[offsets[page]..end])
}

pub fn targets(
    chapter: &[Token],
    passage: &[Token],
    statuses: &HashMap<String, i64>,
) -> Vec<Target> {
    let mut frequency = HashMap::<&str, usize>::new();
    for token in chapter.iter().filter(|token| token.w) {
        *frequency.entry(&token.k).or_default() += 1;
    }

    let mut ranked = HashMap::<&str, (usize, bool, usize)>::new();
    for (index, token) in passage.iter().enumerate().filter(|(_, token)| token.w) {
        let status = statuses.get(&token.k).copied().unwrap_or(0);
        if is_target(status) && token.k.chars().count() <= 60 {
            let learning = status > 0;
            let score =
                frequency.get(token.k.as_str()).copied().unwrap_or(1) + 2 * usize::from(learning);
            ranked.entry(&token.k).or_insert((score, learning, index));
        }
    }
    let mut ranked: Vec<_> = ranked.into_iter().collect();
    ranked.sort_unstable_by_key(|(_, (score, learning, index))| {
        (
            std::cmp::Reverse(*score),
            std::cmp::Reverse(*learning),
            *index,
        )
    });
    let sentences = text::sentences(passage);
    ranked
        .into_iter()
        .map(|(term, (_, _, index))| {
            let sentence = sentences.partition_point(|&(_, end)| end <= index);
            let (start, end) = sentences
                .get(sentence)
                .copied()
                .unwrap_or((index, index + 1));
            let context = passage[start.max(index.saturating_sub(12))..end.min(index + 13)]
                .iter()
                .flat_map(|token| token.t.chars())
                .take(200)
                .collect::<String>()
                .trim()
                .to_owned();
            Target {
                term: term.to_owned(),
                context,
            }
        })
        .collect()
}

pub fn is_target(status: i64) -> bool {
    (0..=3).contains(&status)
}

pub fn known_prompt_words<'a>(
    passage: &[Token],
    statuses: &'a HashMap<String, i64>,
) -> Vec<&'a str> {
    let mut counts = HashMap::<&str, usize>::new();
    for token in passage.iter().filter(|token| token.w) {
        *counts.entry(&token.k).or_default() += 1;
    }
    let mut words: Vec<_> = statuses
        .iter()
        .filter(|(word, status)| **status == 4 && word.chars().count() <= 40)
        .map(|(word, _)| word.as_str())
        .collect();
    words.sort_unstable_by_key(|word| {
        (
            std::cmp::Reverse(counts.get(word).copied().unwrap_or(0)),
            word.chars().count(),
            *word,
        )
    });
    let preferred = words
        .iter()
        .take(240)
        .take_while(|word| counts.contains_key(*word))
        .count();
    words[preferred..].sort_unstable_by_key(|word| (word.chars().count(), *word));
    words.truncate(MAX_KNOWN_PROMPT_WORDS);
    words
}

pub fn next_targets<'a>(targets: &'a [Target], accepted: &[Sentence]) -> Vec<&'a Target> {
    let mut counts = HashMap::<&str, usize>::new();
    for row in accepted {
        *counts.entry(&row.target).or_default() += 1;
    }
    let mut ranked: Vec<_> = targets.iter().collect();
    ranked.sort_by_key(|target| counts.get(target.term.as_str()).copied().unwrap_or(0));
    ranked.truncate(MAX_PROMPT_TARGETS);
    ranked
}

#[derive(Debug)]
pub struct Sentence {
    pub text: String,
    target: String,
}

pub fn sentence_key(tokens: &[Token]) -> Vec<String> {
    tokens
        .iter()
        .filter(|token| token.w)
        .map(|token| token.k.clone())
        .collect()
}

pub fn verify(lang: &str, sentence: &str, statuses: &HashMap<String, i64>) -> Option<Sentence> {
    let sentence = sentence.trim();
    if sentence.chars().count() > 200 || sentence.contains(['\n', '\r']) {
        return None;
    }
    let tokens = text::tokenize(sentence, lang);
    if text::sentences(&tokens).len() != 1 {
        return None;
    }
    let words = tokens.iter().filter(|token| token.w);
    if words.clone().take(2).count() < 2 {
        return None;
    }
    let mut unfamiliar = words.filter_map(|token| {
        let status = statuses.get(&token.k).copied().unwrap_or(0);
        (status != 4).then_some((token, status))
    });
    let (target, status) = unfamiliar.next()?;
    if unfamiliar.next().is_some() || !is_target(status) {
        return None;
    }
    Some(Sentence {
        text: sentence.to_owned(),
        target: target.k.clone(),
    })
}

pub fn original(
    lang: &str,
    passage: &[Token],
    statuses: &HashMap<String, i64>,
    seen: &mut HashSet<Vec<String>>,
    count: usize,
) -> Vec<Sentence> {
    text::sentences(passage)
        .into_iter()
        .filter_map(|(start, end)| {
            let tokens = &passage[start..end];
            let sentence: String = tokens.iter().map(|token| token.t.as_str()).collect();
            let sentence = verify(lang, &sentence, statuses)?;
            seen.insert(sentence_key(tokens)).then_some(sentence)
        })
        .take(count)
        .collect()
}

pub fn generated(
    lang: &str,
    drafts: Vec<Draft>,
    batch: &[&Target],
    statuses: &HashMap<String, i64>,
    seen: &mut HashSet<Vec<String>>,
    count: usize,
) -> Vec<Sentence> {
    drafts
        .into_iter()
        .filter_map(|draft| {
            let sentence = verify(lang, &draft.sentence, statuses)?;
            if !batch.iter().any(|target| target.term == sentence.target) {
                return None;
            }
            seen.insert(sentence_key(&text::tokenize(&sentence.text, lang)))
                .then_some(sentence)
        })
        .take(count)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known(words: &[&str]) -> HashMap<String, i64> {
        words.iter().map(|word| (word.to_string(), 4)).collect()
    }

    #[test]
    fn chapter_practice_uses_utf16_page_and_chapter_frequency() {
        let source = "😀 Fisch. Brot Brot Brot. Kaffee Brot Wasser.";
        let start = "😀 Fisch. Brot Brot Brot. ".encode_utf16().count();
        let page = passage(source, &[0, start], start);
        assert_eq!(page, "Kaffee Brot Wasser.");
        let db = HashMap::from([("kaffee".into(), 1), ("wasser".into(), 5)]);
        let ranked = targets(
            &text::tokenize(source, "de"),
            &text::tokenize(page, "de"),
            &db,
        );
        assert_eq!(
            ranked
                .iter()
                .map(|target| target.term.as_str())
                .collect::<Vec<_>>(),
            ["brot", "kaffee"]
        );
    }

    #[test]
    fn chapter_practice_checks_actual_word_forms_and_mandarin_segmentation() {
        let words = known(&["ich", "trinke", "gern"]);
        assert!(verify("de", "Ich trinke gern Kaffee.", &words).is_some());
        assert!(verify("de", "Ich trinke heute Kaffee.", &words).is_none());
        assert!(verify("de", "Ich trinke Kaffee, Kaffee.", &words).is_none());
        assert!(verify("de", "Ich trinke Kaffee. Ich trinke.", &words).is_none());
        let words = known(&["他", "苹果"]);
        assert_eq!(verify("zh", "他喜欢苹果。", &words).unwrap().target, "喜欢");
        assert!(verify("zh", "他很喜欢苹果。", &words).is_none());
    }

    #[test]
    fn chapter_practice_prefers_originals_and_deduplicates_between_batches() {
        let page = text::tokenize("Ich trinke Kaffee. Ich esse Brot.", "de");
        let words = known(&["ich", "trinke", "esse", "gern", "hier"]);
        let targets = targets(&page, &page, &words);
        let mut seen = HashSet::new();
        let originals = original("de", &page, &words, &mut seen, 1);
        assert_eq!(originals[0].text, "Ich trinke Kaffee.");
        let drafts = [
            "Ich trinke Kaffee!",
            "Hier esse ich gern Brot.",
            "Ich trinke gern Kaffee.",
            "Ich esse gern Reis.",
        ];
        let drafts = drafts
            .into_iter()
            .map(|sentence| Draft {
                sentence: sentence.into(),
            })
            .collect();
        let more = generated(
            "de",
            drafts,
            &next_targets(&targets, &originals),
            &words,
            &mut seen,
            15,
        );
        assert_eq!(
            more.iter().map(|row| row.text.as_str()).collect::<Vec<_>>(),
            ["Hier esse ich gern Brot.", "Ich trinke gern Kaffee."]
        );
    }

    #[test]
    fn chapter_practice_message_round_trips_partial_and_empty_results() {
        for sentences in [vec![], vec!["他喜欢苹果。".into()]] {
            let reply = Reply {
                requested: 22,
                sentences,
            };
            let encoded = reply.message().unwrap();
            let saved = Reply::from_message(&encoded).unwrap();
            assert_eq!(saved.requested, 22);
            assert_eq!(saved.sentences, reply.sentences);
            assert!(Reply::from_message(&escape_reserved_message(&encoded).unwrap()).is_none());
        }
    }

    #[test]
    fn chapter_practice_persists_in_chat_and_uses_updated_vocabulary() {
        let mut connection = crate::db::open(std::path::Path::new(":memory:")).unwrap();
        let chat = crate::db::chat_create(&connection, "de", None).unwrap();
        let set_known = |connection: &rusqlite::Connection, term: &str| {
            crate::db::term_set(
                connection,
                &crate::db::TermUpdate {
                    lang: "de".into(),
                    term: term.into(),
                    status: Some(4),
                    translation: None,
                    note: None,
                    lemma: None,
                    context: None,
                },
            )
            .unwrap();
        };
        for term in ["ich", "trinke"] {
            set_known(&connection, term);
        }
        let words = crate::db::word_statuses(&connection, "de").unwrap();
        let text = "Ich trinke Kaffee.";
        assert!(verify("de", text, &words).is_some());
        let reply = Reply {
            requested: 14,
            sentences: vec![text.into()],
        };
        crate::db::chat_append(
            &mut connection,
            chat,
            "Give me 14 i+1 sentences",
            &reply.message().unwrap(),
            "",
            0.0,
            "i+1 practice",
        )
        .unwrap();
        set_known(&connection, "kaffee");
        let messages = crate::db::chat_messages(&connection, chat).unwrap();
        let saved = Reply::from_message(&messages[1].content).unwrap();
        assert_eq!(saved.sentences, reply.sentences);
        assert!(verify(
            "de",
            text,
            &crate::db::word_statuses(&connection, "de").unwrap()
        )
        .is_none());
    }
}
