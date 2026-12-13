use std::time::Duration;

use chrono::Local;

use crate::db::Database;
use crate::models::{AppSettings, MonitorSnapshot};

/// Send an HTML-formatted message to Telegram Bot API
pub async fn send_telegram_message(
    client: &reqwest::Client,
    bot_token: &str,
    chat_id: &str,
    text: &str,
) -> Result<(), String> {
    let token = bot_token.trim();
    let chat = chat_id.trim();
    if token.is_empty() || chat.is_empty() {
        return Err("Falta Bot Token o Chat ID de Telegram.".to_string());
    }
    let url = format!("https://api.telegram.org/bot{token}/sendMessage");
    let payload = serde_json::json!({
        "chat_id": chat,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": true,
    });
    let resp = client
        .post(&url)
        .json(&payload)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| format!("Error conectando con Telegram: {e}"))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Telegram rechazó el mensaje: {body}"));
    }
    Ok(())
}

/// Build and send the 1x/day Sysvencol Executive Daily Summary email via Resend HTTPS API (port 443)
pub async fn send_daily_email_summary(
    client: &reqwest::Client,
    settings: &AppSettings,
    db: &Database,
    snap: &MonitorSnapshot,
    is_test: bool,
) -> Result<(), String> {
    let api_key = settings.daily_email_resend_key.trim();
    if api_key.is_empty() {
        return Err("Falta la API Key de Resend para enviar correos.".to_string());
    }
    let recipients: Vec<String> = settings
        .daily_email_to
        .split(|c| c == ',' || c == ';' || c == '\n')
        .map(|s| s.trim().to_string())
        .filter(|s| s.contains('@'))
        .collect();
    if recipients.is_empty() {
        return Err("Agrega al menos un correo destinatario válido.".to_string());
    }

    let from = if settings.daily_email_from.trim().is_empty() {
        "Monitor RTO Sysvencol <rto@sysvencol.com>".to_string()
    } else {
        settings.daily_email_from.trim().to_string()
    };

    let today_label = Local::now().format("%d/%m/%Y %H:%M").to_string();
    let outages = db.list_outages(25).unwrap_or_default();
    let total_devs = snap.devices.len();
    let online_devs = snap.online_count + snap.degraded_count;
    let avg_sla = if total_devs > 0 {
        snap.devices.iter().map(|d| d.uptime_pct).sum::<f64>() / total_devs as f64
    } else {
        100.0
    };

    let mut device_rows = String::new();
    for d in &snap.devices {
        let state_badge = match d.state {
            crate::models::LinkState::Online => "<span style='color:#059669;font-weight:700;'>EN LÍNEA</span>",
            crate::models::LinkState::Degraded => "<span style='color:#d97706;font-weight:700;'>DEGRADADO</span>",
            crate::models::LinkState::Offline => "<span style='color:#e11d48;font-weight:700;'>CAÍDO</span>",
            crate::models::LinkState::Maintenance => "<span style='color:#0284c7;font-weight:700;'>MANTENIMIENTO</span>",
            crate::models::LinkState::Waiting => "<span style='color:#64748b;'>ESPERANDO</span>",
        };
        let lat = d
            .latency_ms
            .map(|ms| format!("{ms:.1} ms"))
            .unwrap_or_else(|| "—".to_string());
        device_rows.push_str(&format!(
            "<tr>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;'>{}</td>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;color:#475569;'>{}</td>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;'>{}</td>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;'>{}</td>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:700;'>{:.1}%</td>
                <td style='padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;'>{}</td>
            </tr>",
            html_escape(&d.device.name),
            html_escape(&d.device.host),
            state_badge,
            lat,
            d.uptime_pct,
            d.outages_today
        ));
    }

    let mut outage_rows = String::new();
    for o in outages.iter().take(10) {
        let dur = o
            .duration_sec
            .map(crate::db::format_duration)
            .unwrap_or_else(|| "En curso".to_string());
        outage_rows.push_str(&format!(
            "<tr>
                <td style='padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;'>{}</td>
                <td style='padding:7px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;'>{}</td>
                <td style='padding:7px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;color:#e11d48;font-weight:700;'>{}</td>
                <td style='padding:7px 10px;border-bottom:1px solid #e2e8f0;color:#475569;'>{}</td>
            </tr>",
            html_escape(&o.device_name),
            html_escape(&o.started_at),
            dur,
            html_escape(&o.notes)
        ));
    }
    if outage_rows.is_empty() {
        outage_rows = "<tr><td colspan='4' style='padding:12px;text-align:center;color:#059669;font-weight:600;'>Sin caídas registradas recientemente.</td></tr>".to_string();
    }

    let subject_prefix = if is_test { "[PRUEBA] " } else { "" };
    let subject = format!(
        "{subject_prefix}Resumen Diario RTO — {} ({}) · SLA {:.1}%",
        snap.rig_name, snap.location_name, avg_sla
    );

    let html = format!(
        "<div style='font-family:Inter,Segoe UI,Arial,sans-serif;max-width:680px;margin:0 auto;background:#fcfdfe;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;'>
            <div style='background:#243F60;color:#ffffff;padding:20px 24px;'>
                <div style='font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:#93c5fd;font-weight:800;'>SYSVENCOL, C.A. · MONITOR RTO NEXT</div>
                <h1 style='margin:6px 0 2px 0;font-size:20px;font-weight:900;font-style:italic;'>Resumen Diario — {} ({})</h1>
                <div style='font-size:12px;color:#cbd5e1;'>Emitido: {} · Estación: {}</div>
            </div>
            <div style='padding:20px 24px;'>
                <table style='width:100%;border-collapse:separate;border-spacing:8px 0;margin-bottom:18px;'>
                    <tr>
                        <td style='background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;'>
                            <div style='font-size:10px;color:#64748b;font-weight:800;text-transform:uppercase;'>Disponibilidad SLA</div>
                            <div style='font-size:22px;font-weight:900;color:#059669;font-family:monospace;'>{:.1}%</div>
                        </td>
                        <td style='background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;'>
                            <div style='font-size:10px;color:#64748b;font-weight:800;text-transform:uppercase;'>En Línea</div>
                            <div style='font-size:22px;font-weight:900;color:#2563eb;font-family:monospace;'>{}/{}</div>
                        </td>
                        <td style='background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;'>
                            <div style='font-size:10px;color:#64748b;font-weight:800;text-transform:uppercase;'>Caídos</div>
                            <div style='font-size:22px;font-weight:900;color:#e11d48;font-family:monospace;'>{}</div>
                        </td>
                        <td style='background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;'>
                            <div style='font-size:10px;color:#64748b;font-weight:800;text-transform:uppercase;'>Mantenimiento</div>
                            <div style='font-size:22px;font-weight:900;color:#0284c7;font-family:monospace;'>{}</div>
                        </td>
                    </tr>
                </table>

                <h3 style='font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#334155;margin:16px 0 8px 0;'>Estado de Equipos</h3>
                <table style='width:100%;border-collapse:collapse;font-size:12px;background:#ffffff;border:1px solid #e2e8f0;'>
                    <thead>
                        <tr style='background:#f1f5f9;text-align:left;font-size:10px;text-transform:uppercase;color:#475569;'>
                            <th style='padding:8px 10px;'>Equipo</th>
                            <th style='padding:8px 10px;'>IP</th>
                            <th style='padding:8px 10px;'>Estado</th>
                            <th style='padding:8px 10px;'>Latencia</th>
                            <th style='padding:8px 10px;'>SLA</th>
                            <th style='padding:8px 10px;'>Caídas hoy</th>
                        </tr>
                    </thead>
                    <tbody>{}</tbody>
                </table>

                <h3 style='font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#334155;margin:20px 0 8px 0;'>Últimos Incidentes</h3>
                <table style='width:100%;border-collapse:collapse;font-size:12px;background:#ffffff;border:1px solid #e2e8f0;'>
                    <thead>
                        <tr style='background:#f1f5f9;text-align:left;font-size:10px;text-transform:uppercase;color:#475569;'>
                            <th style='padding:7px 10px;'>Equipo</th>
                            <th style='padding:7px 10px;'>Inicio</th>
                            <th style='padding:7px 10px;'>Duración</th>
                            <th style='padding:7px 10px;'>Notas</th>
                        </tr>
                    </thead>
                    <tbody>{}</tbody>
                </table>

                <div style='margin-top:18px;font-size:11px;color:#64748b;text-align:center;'>
                    {}
                </div>
            </div>
        </div>",
        html_escape(&snap.rig_name),
        html_escape(&snap.location_name),
        today_label,
        html_escape(&snap.station_name),
        avg_sla,
        online_devs,
        total_devs,
        snap.offline_count,
        snap.maintenance_count,
        device_rows,
        outage_rows,
        if settings.app_url.trim().is_empty() {
            "Monitor RTO — Sysvencol, C.A.".to_string()
        } else {
            let safe_url = html_escape(settings.app_url.trim());
            format!(
                "Ver monitoreo en tiempo real en <a href='{safe_url}' style='color:#2563eb;font-weight:700;'>{safe_url}</a>"
            )
        }
    );

    let payload = serde_json::json!({
        "from": from,
        "to": recipients,
        "subject": subject,
        "html": html,
    });

    let resp = client
        .post("https://api.resend.com/emails")
        .header("Authorization", format!("Bearer {api_key}"))
        .json(&payload)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| format!("Error enviando correo vía Resend: {e}"))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Resend rechazó el correo: {body}"));
    }
    Ok(())
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
