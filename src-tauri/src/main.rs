// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "windows")]
    {
        let existing = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !existing.contains("--kiosk-printing") {
            let next = if existing.trim().is_empty() {
                "--kiosk-printing".to_string()
            } else {
                format!("{} --kiosk-printing", existing.trim())
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", next);
        }
    }

    liv_cashier_lib::run()
}
