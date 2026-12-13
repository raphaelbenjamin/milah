//! English-only interface strings for Milah desktop & backend diagnostics.
//! Internal protocol markers ("annulé", "interrompu", `NO_MODEL:`) stay unchanged.

pub fn set(_code: &str) {}

pub fn en() -> bool {
    true
}

/// Learner interface language used for translations and dictionaries (always English).
pub fn native() -> &'static str {
    "en"
}

/// Current device phrase for user-facing messages.
pub fn this_device() -> &'static str {
    if cfg!(windows) {
        "this PC"
    } else if cfg!(target_os = "ios") {
        "this device"
    } else {
        "this Mac"
    }
}

/// Static interface text (always English).
pub fn t(_fr: &'static str, en: &'static str) -> &'static str {
    en
}

/// Formatted interface text (always English).
#[macro_export]
macro_rules! tr {
    ($fr:literal, $en:literal $(,)?) => {
        format!($en)
    };
    ($fr:literal, $en:literal, $($arg:tt)+) => {
        format!($en, $($arg)+)
    };
}
