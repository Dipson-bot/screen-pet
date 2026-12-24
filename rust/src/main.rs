//! Screen-pet: a pet that sits on your desktop and wears the looks you add. Windows, the Mac and Linux.
//!   screen-pet --shot <file.png> [looks.json]   draws a look to a file and ends (checks that the program works)
//! For tests: SCREEN_PET_DATA = a throwaway data folder (on Windows
//! nothing is shown then), SCREEN_PET_SHOTS = a folder for pictures, SCREEN_PET_PICK = a list of files to open instead of asking.
#![cfg_attr(windows, windows_subsystem = "windows")]
mod art;
mod data;
mod page;
mod pet;
mod sys;

use std::{path::PathBuf, sync::OnceLock};

pub fn dir() -> PathBuf {
    static D: OnceLock<PathBuf> = OnceLock::new();
    D.get_or_init(|| std::env::var_os("SCREEN_PET_DATA").map(PathBuf::from).unwrap_or_else(|| sys::config().join("Screen-pet"))).clone()
}
/// A throwaway data folder: no start entry or note is made, and on Windows nothing is shown.
pub fn testing() -> bool { static T: OnceLock<bool> = OnceLock::new(); *T.get_or_init(|| std::env::var_os("SCREEN_PET_DATA").is_some()) }

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).is_some_and(|x| x == "--shot") {
        let look = a.get(3).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).map(|v| if v["list"].is_array() { v["list"][0].clone() } else { v });
        let look = look.unwrap_or_else(|| { use base64::Engine; serde_json::json!({ "src": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(include_bytes!("../../src/icon.png"))) }) });
        let ok = art::Art::new(&look, false, 130.0, 1.0).is_some_and(|x| x.pics[0].save_png(&a[2]).is_ok());
        std::process::exit(!ok as i32);
    }
    if !sys::alone() { return; }
    sys::ready();
    pet::start(data::Data::open(dir()));
    sys::run();
}
