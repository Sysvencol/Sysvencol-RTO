#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    monitor_rto_next_lib::run_with_mode(true);
}
