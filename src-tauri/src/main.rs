// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn ensure_kiosk_printing_argument(existing: &str) -> String {
    let already_present = existing
        .split_whitespace()
        .any(|argument| argument.trim_matches('"') == "--kiosk-printing");

    if already_present {
        existing.to_string()
    } else if existing.trim().is_empty() {
        "--kiosk-printing".to_string()
    } else {
        format!("{} --kiosk-printing", existing.trim())
    }
}

fn main() {
    #[cfg(target_os = "windows")]
    {
        let existing = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
            .unwrap_or_default();
        let next = ensure_kiosk_printing_argument(&existing);
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", next);
    }

    liv_cashier_lib::run()
}

#[cfg(test)]
mod tests {
    use super::ensure_kiosk_printing_argument;

    #[test]
    fn appends_kiosk_printing_when_missing() {
        assert_eq!(
            ensure_kiosk_printing_argument("--disable-features=Translate"),
            "--disable-features=Translate --kiosk-printing"
        );
    }

    #[test]
    fn does_not_append_duplicate_exact_argument() {
        assert_eq!(
            ensure_kiosk_printing_argument("--kiosk-printing --disable-features=Translate"),
            "--kiosk-printing --disable-features=Translate"
        );
    }

    #[test]
    fn similar_argument_name_does_not_count_as_kiosk_printing() {
        assert_eq!(
            ensure_kiosk_printing_argument("--kiosk-printing-disabled"),
            "--kiosk-printing-disabled --kiosk-printing"
        );
    }
}
