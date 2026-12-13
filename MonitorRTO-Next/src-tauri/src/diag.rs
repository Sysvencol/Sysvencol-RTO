use std::process::Command;

use crate::models::ProbeKind;
use crate::probe::run_probe;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Single diagnostic probe (ICMP or TCP port)
pub async fn run_quick_probe(
    host: &str,
    port: Option<u16>,
    timeout_ms: u64,
) -> (bool, Option<f64>, Option<String>) {
    let hc = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .unwrap_or_default();
    let kind = if port.is_some() {
        ProbeKind::Tcp
    } else {
        ProbeKind::Icmp
    };
    let out = run_probe(&kind, host.trim(), port, timeout_ms.clamp(300, 5000), &hc).await;
    (out.ok, out.latency_ms, out.error)
}

/// Run Windows `tracert -d -h 12 -w 900 <host>` silently in background thread
pub async fn run_traceroute(host: String) -> Result<String, String> {
    let target = host.trim().to_string();
    if target.is_empty()
        || !target
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
    {
        return Err("Host o IP inválido para Traceroute.".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new("tracert");
        cmd.args(["-d", "-h", "12", "-w", "900", &target]);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let output = cmd
            .output()
            .map_err(|e| format!("Error ejecutando tracert: {e}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        if stdout.trim().is_empty() && !stderr.trim().is_empty() {
            return Err(stderr);
        }
        Ok(stdout)
    })
    .await
    .map_err(|e| format!("Error interno en traceroute: {e}"))?
}
