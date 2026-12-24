//! What each system does its own way. Every place and size is in the screen's own pixels.
use crate::pet::Rect;
#[cfg(windows)]
#[path = "sys_windows.rs"]
mod own;
#[cfg(target_os = "macos")]
#[path = "sys_mac.rs"]
mod own;
#[cfg(all(unix, not(target_os = "macos")))]
#[path = "sys_linux.rs"]
mod own;
#[cfg(unix)]
#[path = "unix.rs"]
mod unix;
pub use own::*;
#[cfg(unix)]
pub use unix::*;

pub struct Screen { pub work: Rect, pub main: bool }
#[derive(Clone, Default)]
pub struct Item { pub name: String, pub id: usize, pub on: bool, pub grey: bool, pub line: bool, pub sub: Option<Vec<Item>> }
#[derive(Clone, Copy, PartialEq)]
pub enum Line { Left, Mid }
/// `wrap`: over several lines, from the top; else one line in the middle of its box.
pub struct Text<'a> { pub x: f32, pub y: f32, pub w: f32, pub h: f32, pub s: &'a str, pub px: f32, pub bold: bool, pub c: u32, pub side: Line, pub wrap: bool }
