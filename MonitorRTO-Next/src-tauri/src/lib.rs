mod alerts;
mod autostart;
mod commands;
mod db;
mod diag;
mod engine;
mod infisical;
mod mesh;
mod mikrotik;
mod models;
mod probe;
mod scanner;
mod telemetry;
mod turso;

use std::io::{Read, Write};
use std::net::{TcpListener as StdTcpListener, TcpStream as StdTcpStream};
use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

use commands::AppState;
use db::Database;
use engine::MonitorEngine;
use models::WidgetStatus;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client_mode = std::env::args().any(|a| a == "--client");
    run_with_mode(client_mode);
}

pub fn run_with_mode(force_client_mode: bool) {
    let client_mode = force_client_mode || std::env::args().any(|a| a == "--client");
    let widget_only = client_mode || std::env::args().any(|a| a == "--widget-only");

    // Single-Instance Singleton Lock:
    // Monitor uses 127.0.0.1:47891, Client uses 127.0.0.1:47892.
    // If already running, notify the existing instance to come to foreground and exit immediately!
    let singleton_port: u16 = if client_mode { 47892 } else { 47891 };
    let singleton_addr = format!("127.0.0.1:{singleton_port}");
    let singleton_listener = match StdTcpListener::bind(&singleton_addr) {
        Ok(listener) => Some(listener),
        Err(_) => {
            if let Ok(mut stream) = StdTcpStream::connect(&singleton_addr) {
                let _ = stream.write_all(b"SHOW");
                let _ = stream.flush();
            }
            return;
        }
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            // Spawn Singleton wake-up listener so double-clicking the .exe always focuses this instance
            if let Some(listener) = singleton_listener {
                let app_wake = app.handle().clone();
                std::thread::spawn(move || {
                    for stream in listener.incoming().flatten() {
                        let mut s = stream;
                        let mut buf = [0u8; 16];
                        let _ = s.read(&mut buf);
                        let target = if widget_only { "widget" } else { "main" };
                        if let Some(win) = app_wake.get_webview_window(target) {
                            let _ = win.show();
                            let _ = win.unminimize();
                            if !widget_only {
                                let _ = win.set_always_on_top(true);
                                let _ = win.set_focus();
                                let _ = win.set_always_on_top(false);
                            } else {
                                let _ = win.set_always_on_top(true);
                                let _ = win.set_focus();
                            }
                        } else if widget_only {
                            let app_open = app_wake.clone();
                            tauri::async_runtime::spawn(async move {
                                let state = app_open.state::<AppState>();
                                let _ = commands::open_widget_window(app_open.clone(), state).await;
                            });
                        }
                    }
                });
            }
            // Portable-first data directory:
            // Stores DB & logs right next to the executable (`datos/` for Monitor, `datos-cliente/` for Client)
            // so copying the folder to any PC or USB keeps 100% of devices, diagram, templates & credentials!
            // Falls back to %APPDATA% only if the executable folder is read-only (e.g. Program Files).
            let appdata_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default().join("datos"));
            let portable_subdir = if client_mode { "datos-cliente" } else { "datos" };
            let data_dir = std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.join(portable_subdir)))
                .filter(|dir| {
                    if std::fs::create_dir_all(dir).is_err() {
                        return false;
                    }
                    let probe = dir.join(".writable_check");
                    if std::fs::write(&probe, b"ok").is_ok() {
                        let _ = std::fs::remove_file(&probe);
                        true
                    } else {
                        false
                    }
                })
                .unwrap_or_else(|| appdata_dir.clone());

            // One-time seamless migration from legacy %APPDATA% into portable `datos/` if portable DB doesn't exist yet
            if !client_mode && data_dir != appdata_dir {
                let portable_db = data_dir.join("monitor_rto.db");
                let legacy_db = appdata_dir.join("monitor_rto.db");
                if !portable_db.exists() && legacy_db.exists() {
                    let _ = std::fs::copy(&legacy_db, &portable_db);
                }
            }

            let database = Arc::new(Database::open(data_dir).expect("No se pudo abrir SQLite"));
            let engine = MonitorEngine::new(database, client_mode)
                .expect("No se pudo inicializar MonitorEngine");

            app.manage(AppState {
                engine: Arc::clone(&engine),
                widget_only,
                client_mode,
            });

            // Start async engine + Spiderweb LAN Mesh
            let handle = app.handle().clone();
            let engine_start = Arc::clone(&engine);
            tauri::async_runtime::spawn(async move {
                if let Err(err) = engine_start.start(handle).await {
                    eprintln!("Error iniciando motor RTO: {err}");
                }
            });

            // In --widget-only or --client mode, hide main window and open ONLY the floating Widget
            if widget_only {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
                let app_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let state = app_handle.state::<AppState>();
                    let _ = commands::open_widget_window(app_handle.clone(), state).await;
                });
            }

            // Build Windows System Tray
            let lock_item = MenuItem::with_id(app, "lock_widget", "Fijar / Desbloquear Widget", true, None::<&str>)?;
            let mute_item = MenuItem::with_id(app, "mute", "Silenciar / Activar alarma", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Salir completamente", true, None::<&str>)?;

            let menu = if widget_only {
                let widget_item = MenuItem::with_id(app, "widget", "Mostrar Widget", true, None::<&str>)?;
                Menu::with_items(app, &[&widget_item, &lock_item, &mute_item, &quit_item])?
            } else {
                let show_item = MenuItem::with_id(app, "show", "Mostrar Monitor RTO", true, None::<&str>)?;
                let widget_item = MenuItem::with_id(app, "widget", "Abrir / Cerrar Widget", true, None::<&str>)?;
                Menu::with_items(
                    app,
                    &[&show_item, &widget_item, &lock_item, &mute_item, &quit_item],
                )?
            };

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip(if client_mode {
                    "Monitor RTO — Cliente LAN"
                } else if widget_only {
                    "Monitor RTO — Solo Widget"
                } else {
                    "Monitor RTO — PC Monitor"
                })
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => {
                        if !widget_only {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.unminimize();
                                let _ = win.set_always_on_top(true);
                                let _ = win.set_focus();
                                let _ = win.set_always_on_top(false);
                            }
                        }
                    }
                    "widget" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = app_handle.state::<AppState>();
                            if !widget_only && app_handle.get_webview_window("widget").is_some() {
                                let _ = commands::close_widget_window(app_handle.clone(), state).await;
                            } else {
                                let _ = commands::open_widget_window(app_handle.clone(), state).await;
                            }
                        });
                    }
                    "lock_widget" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = app_handle.state::<AppState>();
                            let next_locked = !state.engine.settings.read().await.widget_locked;
                            let _ = commands::set_widget_locked(app_handle.clone(), state, next_locked).await;
                        });
                    }
                    "mute" => {
                        let state = app.state::<AppState>();
                        let eng = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let mut s = eng.settings.write().await;
                            s.alarm_muted = !s.alarm_muted;
                            let _ = eng.db.save_settings(&s);
                            drop(s);
                            eng.emit_snapshot_now().await;
                        });
                    }
                    "quit" => {
                        let state = app.state::<AppState>();
                        let eng = Arc::clone(&state.engine);
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            eng.shutdown().await;
                            app_handle.exit(0);
                        });
                    }
                    _ => {}
                })
                .on_tray_icon_event(move |tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let target = if widget_only { "widget" } else { "main" };
                        if let Some(win) = app.get_webview_window(target) {
                            let _ = win.show();
                            let _ = win.unminimize();
                            if !widget_only {
                                let _ = win.set_always_on_top(true);
                                let _ = win.set_focus();
                                let _ = win.set_always_on_top(false);
                            } else {
                                let _ = win.set_focus();
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();

            if label == "widget" {
                let app = window.app_handle().clone();
                match event {
                    WindowEvent::Moved(pos) => {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let x = pos.x as f64 / scale;
                        let y = pos.y as f64 / scale;
                        let state = app.state::<AppState>();
                        let eng = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let mut s = eng.settings.write().await;
                            s.widget_x = Some(x);
                            s.widget_y = Some(y);
                            let _ = eng.db.save_settings(&s);
                        });
                    }
                    WindowEvent::Resized(size) => {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let w = (size.width as f64 / scale).round();
                        let h = (size.height as f64 / scale).round();
                        if w >= 120.0 && h >= 48.0 {
                            let state = app.state::<AppState>();
                            let eng = Arc::clone(&state.engine);
                            tauri::async_runtime::spawn(async move {
                                let mut s = eng.settings.write().await;
                                if (s.widget_width - w).abs() >= 2.0 || (s.widget_height - h).abs() >= 2.0 {
                                    s.widget_width = w;
                                    s.widget_height = h;
                                    let _ = eng.db.save_settings(&s);
                                }
                            });
                        }
                    }
                    WindowEvent::Destroyed => {
                        let state = app.state::<AppState>();
                        let eng = Arc::clone(&state.engine);
                        tauri::async_runtime::spawn(async move {
                            let locked = eng.settings.read().await.widget_locked;
                            let _ = app.emit("widget:status", &WidgetStatus { open: false, locked });
                        });
                    }
                    _ => {}
                }
                return;
            }

            if label == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let app = window.app_handle();
                    let state = app.state::<AppState>();
                    let minimize_to_tray = tauri::async_runtime::block_on(async {
                        state.engine.settings.read().await.minimize_to_tray
                    });

                    if minimize_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    } else {
                        let eng = Arc::clone(&state.engine);
                        tauri::async_runtime::block_on(async move {
                            eng.shutdown().await;
                        });
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::save_device,
            commands::delete_device,
            commands::reorder_devices,
            commands::import_legacy_json,
            commands::trigger_refresh,
            commands::get_outages,
            commands::update_outage_note,
            commands::get_daily_summary,
            commands::export_csv_reports,
            commands::open_logs_folder,
            commands::get_settings,
            commands::save_settings,
            commands::toggle_mute_alarm,
            commands::test_webhook,
            commands::show_main_window,
            commands::get_widget_status,
            commands::open_widget_window,
            commands::close_widget_window,
            commands::set_widget_locked,
            commands::set_widget_size,
            commands::save_diagram_positions,
            commands::save_diagram_data,
            commands::mikrotik_get_rules,
            commands::mikrotik_set_rule_disabled,
            commands::mikrotik_create_rule,
            commands::mikrotik_update_rule,
            commands::mikrotik_delete_rule,
            commands::list_locations,
            commands::save_location,
            commands::delete_location,
            commands::list_rigs,
            commands::save_rig,
            commands::delete_rig,
            commands::set_active_rig,
            commands::save_widget_template,
            commands::get_app_mode,
            commands::get_mesh_status,
            commands::save_client_connection,
            commands::get_local_node_id,
            commands::save_client_profile,
            commands::delete_client_profile,
            commands::forget_known_client,
            commands::sync_turso_now,
            commands::sync_infisical_now,
            commands::reset_operational_data,
            commands::set_device_maintenance,
            commands::get_device_latency_24h,
            commands::scan_network_subnet,
            commands::diag_quick_probe,
            commands::diag_traceroute,
            commands::test_telegram_alert,
            commands::test_daily_email_alert,
            commands::get_autostart_status,
            commands::set_autostart_status,
            commands::save_exported_file,
        ])
        .run(tauri::generate_context!())
        .expect("Error ejecutando Monitor RTO");
}
