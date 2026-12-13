use std::sync::Arc;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::engine::MonitorEngine;
use crate::mikrotik::{
    self, CreateMikrotikRuleInput, MikrotikOverview, UpdateMikrotikRuleInput,
};
use crate::models::{
    AppSettings, ClientProfile, DailySummaryRow, Device, DiagramPos, Location, MeshStatus,
    MonitorSnapshot, OutageRecord, Rig, WidgetStatus, WidgetTemplate,
};
use crate::turso;

pub struct AppState {
    pub engine: Arc<MonitorEngine>,
    pub widget_only: bool,
    pub client_mode: bool,
}

#[tauri::command]
pub async fn get_snapshot(state: State<'_, AppState>) -> Result<MonitorSnapshot, String> {
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn save_device(
    state: State<'_, AppState>,
    device: Device,
) -> Result<MonitorSnapshot, String> {
    if device.name.trim().is_empty() || device.host.trim().is_empty() {
        return Err("El nombre y la dirección IP/Host son obligatorios.".to_string());
    }
    state.engine.db.upsert_device(&device)?;
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn delete_device(
    state: State<'_, AppState>,
    id: String,
) -> Result<MonitorSnapshot, String> {
    state.engine.db.delete_device(&id)?;
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn reorder_devices(
    state: State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<MonitorSnapshot, String> {
    state.engine.db.reorder_devices(&ordered_ids)?;
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn import_legacy_json(
    state: State<'_, AppState>,
    json_content: String,
) -> Result<usize, String> {
    let rig_id = state.engine.settings.read().await.active_rig_id.clone();
    let count = state.engine.db.import_legacy_equipos_json(&json_content, &rig_id)?;
    state.engine.reload_devices().await?;
    Ok(count)
}

#[tauri::command]
pub async fn trigger_refresh(state: State<'_, AppState>) -> Result<MonitorSnapshot, String> {
    state.engine.trigger_immediate_probes();
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn get_outages(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<OutageRecord>, String> {
    state.engine.db.list_outages(limit.unwrap_or(200))
}

#[tauri::command]
pub async fn update_outage_note(
    state: State<'_, AppState>,
    id: i64,
    note: String,
) -> Result<(), String> {
    state.engine.db.update_outage_note(id, &note)
}

#[tauri::command]
pub async fn get_daily_summary(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<DailySummaryRow>, String> {
    state.engine.db.list_daily_summary(limit.unwrap_or(200))
}

#[tauri::command]
pub async fn export_csv_reports(state: State<'_, AppState>) -> Result<(String, String), String> {
    state.engine.db.export_monthly_csvs()
}

#[tauri::command]
pub async fn open_logs_folder(state: State<'_, AppState>) -> Result<String, String> {
    let _ = state.engine.db.export_monthly_csvs();
    let dir = state.engine.db.logs_dir.clone();
    let dir_str = dir.to_string_lossy().to_string();

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;
    }

    Ok(dir_str)
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.engine.settings.read().await.clone())
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state.engine.db.save_settings(&settings)?;
    {
        let mut s = state.engine.settings.write().await;
        *s = settings.clone();
    }
    state.engine.emit_snapshot_now().await;
    Ok(settings)
}

#[tauri::command]
pub async fn toggle_mute_alarm(state: State<'_, AppState>) -> Result<bool, String> {
    let next_muted = {
        let mut s = state.engine.settings.write().await;
        s.alarm_muted = !s.alarm_muted;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
        copy.alarm_muted
    };
    state.engine.emit_snapshot_now().await;
    Ok(next_muted)
}

#[tauri::command]
pub async fn test_webhook(url: String) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("Ingresa una URL de webhook válida.".to_string());
    }
    let client = reqwest::Client::new();
    let payload = serde_json::json!({
        "text": "🔔 Prueba de conexión — Monitor RTO Sysvencol v2.0",
        "content": "🔔 Prueba de conexión — Monitor RTO Sysvencol v2.0",
    });
    let resp = client
        .post(trimmed)
        .json(&payload)
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| format!("Error enviando webhook: {e}"))?;

    if resp.status().is_success() {
        Ok(format!("Webhook enviado correctamente (HTTP {})", resp.status().as_u16()))
    } else {
        Err(format!("El servidor respondió HTTP {}", resp.status().as_u16()))
    }
}

pub async fn emit_widget_status(app: &AppHandle, engine: &MonitorEngine) -> WidgetStatus {
    let open = app.get_webview_window("widget").is_some();
    let locked = engine.settings.read().await.widget_locked;
    let status = WidgetStatus { open, locked };
    let _ = app.emit("widget:status", &status);
    status
}

#[tauri::command]
pub async fn show_main_window(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if state.widget_only {
        return Ok(());
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
        let _ = win.set_always_on_top(false);
    }
    Ok(())
}

#[tauri::command]
pub async fn get_widget_status(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<WidgetStatus, String> {
    let open = app.get_webview_window("widget").is_some();
    let locked = state.engine.settings.read().await.widget_locked;
    Ok(WidgetStatus { open, locked })
}

#[tauri::command]
pub async fn open_widget_window(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<WidgetStatus, String> {
    if let Some(win) = app.get_webview_window("widget") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_always_on_top(true);
        return Ok(emit_widget_status(&app, &state.engine).await);
    }

    let settings = state.engine.settings.read().await.clone();
    let width = settings.widget_width.clamp(120.0, 2400.0);
    let height = settings.widget_height.clamp(42.0, 1400.0);

    let mut builder = WebviewWindowBuilder::new(
        &app,
        "widget",
        WebviewUrl::App("index.html#widget".into()),
    )
    .title("Monitor RTO — Widget")
    .inner_size(width, height)
    .min_inner_size(120.0, 42.0)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(!settings.widget_locked)
    .shadow(true);

    if let (Some(x), Some(y)) = (settings.widget_x, settings.widget_y) {
        builder = builder.position(x, y);
    }

    builder
        .build()
        .map_err(|e| format!("No se pudo crear la ventana Widget: {e}"))?;

    Ok(emit_widget_status(&app, &state.engine).await)
}

#[tauri::command]
pub async fn close_widget_window(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<WidgetStatus, String> {
    if let Some(win) = app.get_webview_window("widget") {
        if state.client_mode {
            // In Client mode, hide to tray so telemetry, relay, and remote open still work!
            let _ = win.hide();
        } else {
            let _ = win.destroy();
        }
    }
    let locked = state.engine.settings.read().await.widget_locked;
    let status = WidgetStatus { open: false, locked };
    let _ = app.emit("widget:status", &status);
    Ok(status)
}

#[tauri::command]
pub async fn set_widget_size(
    app: AppHandle,
    state: State<'_, AppState>,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let w = width.clamp(140.0, 2400.0);
    let h = height.clamp(50.0, 1400.0);
    let was_locked = {
        let mut s = state.engine.settings.write().await;
        s.widget_width = w;
        s.widget_height = h;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
        s.widget_locked
    };
    if let Some(win) = app.get_webview_window("widget") {
        if was_locked {
            let _ = win.set_resizable(true);
        }
        let _ = win.set_size(LogicalSize::new(w, h));
        if was_locked {
            let _ = win.set_resizable(false);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn save_diagram_positions(
    state: State<'_, AppState>,
    positions: std::collections::HashMap<String, DiagramPos>,
) -> Result<(), String> {
    let mut s = state.engine.settings.write().await;
    s.diagram_positions = positions;
    let copy = s.clone();
    state.engine.db.save_settings(&copy)?;
    Ok(())
}

#[tauri::command]
pub async fn save_diagram_data(
    state: State<'_, AppState>,
    data: serde_json::Value,
) -> Result<(), String> {
    let mut s = state.engine.settings.write().await;
    s.diagram_data = Some(data);
    let copy = s.clone();
    state.engine.db.save_settings(&copy)?;
    Ok(())
}

#[tauri::command]
pub async fn set_widget_locked(
    app: AppHandle,
    state: State<'_, AppState>,
    locked: bool,
) -> Result<WidgetStatus, String> {
    {
        let mut s = state.engine.settings.write().await;
        s.widget_locked = locked;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
    }

    if let Some(win) = app.get_webview_window("widget") {
        let _ = win.set_resizable(!locked);
        let _ = win.set_always_on_top(true);
    }

    Ok(emit_widget_status(&app, &state.engine).await)
}

#[tauri::command]
pub async fn mikrotik_get_rules(state: State<'_, AppState>) -> Result<MikrotikOverview, String> {
    if state.widget_only {
        return Err("El control de MikroTik solo está disponible en la App Principal.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    mikrotik::fetch_rules(&settings).await
}

#[tauri::command]
pub async fn mikrotik_set_rule_disabled(
    state: State<'_, AppState>,
    kind: String,
    rule_id: String,
    disabled: bool,
) -> Result<MikrotikOverview, String> {
    if state.widget_only {
        return Err("El control de MikroTik solo está disponible en la App Principal.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    mikrotik::set_rule_disabled(&settings, &kind, &rule_id, disabled).await?;
    mikrotik::fetch_rules(&settings).await
}

#[tauri::command]
pub async fn mikrotik_create_rule(
    state: State<'_, AppState>,
    input: CreateMikrotikRuleInput,
) -> Result<MikrotikOverview, String> {
    if state.widget_only {
        return Err("El control de MikroTik solo está disponible en la App Principal.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    mikrotik::create_rule(&settings, &input).await?;
    mikrotik::fetch_rules(&settings).await
}

#[tauri::command]
pub async fn mikrotik_update_rule(
    state: State<'_, AppState>,
    input: UpdateMikrotikRuleInput,
) -> Result<MikrotikOverview, String> {
    if state.widget_only {
        return Err("El control de MikroTik solo está disponible en la App Principal.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    mikrotik::update_rule(&settings, &input).await?;
    mikrotik::fetch_rules(&settings).await
}

#[tauri::command]
pub async fn mikrotik_delete_rule(
    state: State<'_, AppState>,
    kind: String,
    rule_id: String,
) -> Result<MikrotikOverview, String> {
    if state.widget_only {
        return Err("El control de MikroTik solo está disponible en la App Principal.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    mikrotik::delete_rule(&settings, &kind, &rule_id).await?;
    mikrotik::fetch_rules(&settings).await
}

// =========================================================================
// Locations & Rigs (3-Level Hierarchy: Ubicación -> Taladro/Sede -> Equipos)
// =========================================================================

#[tauri::command]
pub async fn list_locations(state: State<'_, AppState>) -> Result<Vec<Location>, String> {
    state.engine.db.list_locations()
}

#[tauri::command]
pub async fn save_location(
    state: State<'_, AppState>,
    location: Location,
) -> Result<Vec<Location>, String> {
    if location.name.trim().is_empty() {
        return Err("El nombre de la ubicación es obligatorio.".to_string());
    }
    state.engine.db.upsert_location(&location)?;
    state.engine.db.list_locations()
}

#[tauri::command]
pub async fn delete_location(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<Location>, String> {
    state.engine.db.delete_location(&id)?;
    state.engine.db.list_locations()
}

#[tauri::command]
pub async fn list_rigs(state: State<'_, AppState>) -> Result<Vec<Rig>, String> {
    state.engine.db.list_rigs()
}

#[tauri::command]
pub async fn save_rig(state: State<'_, AppState>, rig: Rig) -> Result<Vec<Rig>, String> {
    if rig.name.trim().is_empty() {
        return Err("El nombre del taladro o sede es obligatorio.".to_string());
    }
    state.engine.db.upsert_rig(&rig)?;
    state.engine.db.list_rigs()
}

#[tauri::command]
pub async fn delete_rig(state: State<'_, AppState>, id: String) -> Result<Vec<Rig>, String> {
    state.engine.db.delete_rig(&id)?;
    state.engine.db.list_rigs()
}

#[tauri::command]
pub async fn set_active_rig(
    state: State<'_, AppState>,
    rig_id: String,
) -> Result<MonitorSnapshot, String> {
    {
        let mut s = state.engine.settings.write().await;
        s.active_rig_id = rig_id;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
    }
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

// =========================================================================
// Widget Template Customization (synced immediately to all LAN Clients)
// =========================================================================

#[tauri::command]
pub async fn save_widget_template(
    state: State<'_, AppState>,
    template: WidgetTemplate,
) -> Result<MonitorSnapshot, String> {
    {
        let mut s = state.engine.settings.write().await;
        s.widget_template = template;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
    }
    state.engine.emit_snapshot_now().await;
    Ok(state.engine.snapshot().await)
}

// =========================================================================
// Spiderweb LAN Mesh & Turso Cloud Sync
// =========================================================================

#[tauri::command]
pub async fn get_app_mode(state: State<'_, AppState>) -> Result<String, String> {
    if state.client_mode {
        Ok("client".to_string())
    } else if state.widget_only {
        Ok("widget".to_string())
    } else {
        Ok("monitor".to_string())
    }
}

#[tauri::command]
pub async fn get_mesh_status(state: State<'_, AppState>) -> Result<MeshStatus, String> {
    let settings = state.engine.settings.read().await.clone();
    Ok(state.engine.mesh.status(&settings).await)
}

#[tauri::command]
pub async fn save_client_connection(
    state: State<'_, AppState>,
    peers: Vec<String>,
    token: String,
    relay_enabled: bool,
) -> Result<AppSettings, String> {
    let copy = {
        let mut s = state.engine.settings.write().await;
        s.client_peers = peers
            .into_iter()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect();
        s.mesh_token = token.trim().to_string();
        s.client_relay_enabled = relay_enabled;
        let copy = s.clone();
        state.engine.db.save_settings(&copy)?;
        copy
    };
    state.engine.mesh.trigger_reconnect();
    Ok(copy)
}

#[tauri::command]
pub async fn get_local_node_id(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.engine.mesh.node_id.clone())
}

#[tauri::command]
pub async fn save_client_profile(
    state: State<'_, AppState>,
    profile: ClientProfile,
) -> Result<MonitorSnapshot, String> {
    state.engine.db.upsert_client_profile(&profile)?;
    state.engine.emit_snapshot_now().await;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn delete_client_profile(
    state: State<'_, AppState>,
    node_id: String,
) -> Result<MonitorSnapshot, String> {
    state.engine.db.delete_client_profile(&node_id)?;
    state.engine.emit_snapshot_now().await;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn forget_known_client(
    state: State<'_, AppState>,
    node_id: String,
) -> Result<MeshStatus, String> {
    state.engine.mesh.forget_client(&node_id).await?;
    state.engine.emit_snapshot_now().await;
    let settings = state.engine.settings.read().await.clone();
    Ok(state.engine.mesh.status(&settings).await)
}

#[tauri::command]
pub async fn sync_turso_now(state: State<'_, AppState>) -> Result<String, String> {
    if state.client_mode {
        return Err("Solo la PC Monitor sincroniza con Turso.".to_string());
    }
    let settings = state.engine.settings.read().await.clone();
    let snap = state.engine.snapshot().await;
    let known = state.engine.mesh.get_all_known_clients().await;
    turso::sync_snapshot_to_turso(&settings, &state.engine.db, &snap, &known).await
}

#[tauri::command]
pub async fn sync_infisical_now(
    state: State<'_, AppState>,
) -> Result<crate::infisical::InfisicalSyncReport, String> {
    if state.client_mode {
        return Err("Solo la PC Monitor sincroniza secretos con Infisical.".to_string());
    }
    let current = state.engine.settings.read().await.clone();
    let secrets = crate::infisical::fetch_secrets_from_infisical(&current).await?;
    let loaded_keys = {
        let mut s = state.engine.settings.write().await;
        let keys = crate::infisical::apply_secret_map(&mut s, &secrets);
        state.engine.db.save_settings(&s)?;
        keys
    };
    state.engine.emit_snapshot_now().await;
    Ok(crate::infisical::InfisicalSyncReport {
        loaded_keys,
        source: "infisical".to_string(),
        environment: current.infisical_environment,
    })
}

#[tauri::command]
pub async fn reset_operational_data(
    state: State<'_, AppState>,
) -> Result<MonitorSnapshot, String> {
    if state.client_mode {
        return Err("Solo la PC Monitor puede limpiar los registros.".to_string());
    }
    state.engine.db.reset_operational_data()?;
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn set_device_maintenance(
    state: State<'_, AppState>,
    device_id: String,
    minutes: Option<i64>,
    manual: bool,
    reason: String,
) -> Result<MonitorSnapshot, String> {
    let until = if manual {
        Some("MANUAL".to_string())
    } else if let Some(mins) = minutes {
        if mins > 0 {
            let target = chrono::Utc::now() + chrono::Duration::minutes(mins);
            Some(target.to_rfc3339())
        } else {
            None
        }
    } else {
        None
    };

    state
        .engine
        .db
        .set_device_maintenance(&device_id, until.as_deref(), reason.trim())?;
    state.engine.reload_devices().await?;
    Ok(state.engine.snapshot().await)
}

#[tauri::command]
pub async fn get_device_latency_24h(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<Vec<crate::models::LatencySample>, String> {
    state.engine.db.get_latency_samples_24h(&device_id)
}

#[tauri::command]
pub async fn scan_network_subnet(
    state: State<'_, AppState>,
    subnet: String,
) -> Result<Vec<crate::models::ScannedHost>, String> {
    let existing: std::collections::HashSet<String> = state
        .engine
        .db
        .list_devices()
        .unwrap_or_default()
        .into_iter()
        .map(|d| d.host.trim().to_string())
        .collect();
    crate::scanner::scan_subnet_24(&subnet, existing).await
}

#[tauri::command]
pub async fn diag_quick_probe(
    host: String,
    port: Option<u16>,
) -> Result<serde_json::Value, String> {
    let (ok, latency_ms, error) = crate::diag::run_quick_probe(&host, port, 1500).await;
    Ok(serde_json::json!({
        "ok": ok,
        "latencyMs": latency_ms,
        "error": error,
    }))
}

#[tauri::command]
pub async fn diag_traceroute(host: String) -> Result<String, String> {
    crate::diag::run_traceroute(host).await
}

#[tauri::command]
pub async fn test_telegram_alert(
    state: State<'_, AppState>,
    bot_token: String,
    chat_id: String,
) -> Result<String, String> {
    let snap = state.engine.snapshot().await;
    let client = reqwest::Client::new();
    let msg = format!(
        "✅ <b>PRUEBA DE CONEXIÓN — SYSVENCOL MONITOR RTO</b>\n<b>Taladro:</b> {} ({})\n<b>Equipos en línea:</b> {}/{}\n<b>Estación:</b> {}",
        snap.rig_name,
        snap.location_name,
        snap.online_count + snap.degraded_count,
        snap.devices.len(),
        snap.station_name
    );
    crate::alerts::send_telegram_message(&client, &bot_token, &chat_id, &msg).await?;
    Ok("Mensaje de prueba enviado a Telegram.".to_string())
}

#[tauri::command]
pub async fn test_daily_email_alert(state: State<'_, AppState>) -> Result<String, String> {
    let settings = state.engine.settings.read().await.clone();
    let snap = state.engine.snapshot().await;
    let client = reqwest::Client::new();
    crate::alerts::send_daily_email_summary(&client, &settings, &state.engine.db, &snap, true)
        .await?;
    Ok("Correo de resumen diario de prueba enviado correctamente.".to_string())
}

#[tauri::command]
pub async fn get_autostart_status(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(crate::autostart::get_autostart_enabled(state.client_mode))
}

#[tauri::command]
pub async fn set_autostart_status(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, String> {
    crate::autostart::set_autostart_enabled(state.client_mode, enabled)
}

#[tauri::command]
pub async fn save_exported_file(
    state: State<'_, AppState>,
    filename: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let safe_name: String = filename
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '))
        .collect();
    let final_name = if safe_name.trim().is_empty() {
        format!("reporte-{}.bin", chrono::Local::now().format("%Y%m%d-%H%M%S"))
    } else {
        safe_name
    };
    let path = state.engine.db.logs_dir.join(&final_name);
    std::fs::write(&path, &bytes).map_err(|e| format!("Error guardando archivo: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", &path.to_string_lossy()])
            .creation_flags(0x08000000)
            .spawn();
    }
    Ok(path.to_string_lossy().to_string())
}
