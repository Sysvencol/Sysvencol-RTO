use std::collections::{HashMap, HashSet};
use std::process::Command;

use crate::models::{ProbeKind, ScannedHost};
use crate::probe::run_probe;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Parse Windows `arp -a` output into a map of IP -> MAC
fn read_arp_table() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut cmd = Command::new("arp");
    cmd.arg("-a");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(out) = cmd.output() else {
        return map;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 2 && parts[0].split('.').count() == 4 {
            let mac = parts[1].replace('-', ":").to_uppercase();
            if mac.len() == 17 && mac != "FF:FF:FF:FF:FF:FF" {
                map.insert(parts[0].to_string(), mac);
            }
        }
    }
    map
}

fn guess_vendor(mac: &str) -> Option<String> {
    let prefix = mac.get(0..8)?.to_uppercase();
    let v = match prefix.as_str() {
        "DC:2C:6E" | "48:A9:8A" | "C4:AD:34" | "74:4D:28" | "B8:69:F4" | "E4:8D:8C" | "08:55:31" => "MikroTik",
        "18:E8:29" | "78:8A:20" | "F0:9F:C2" | "B4:FB:E4" | "68:D7:9A" | "24:5A:4C" => "Ubiquiti",
        "C0:56:E3" | "BC:AD:28" | "44:19:B6" | "A4:14:37" | "54:C4:15" => "Hikvision",
        "D4:3D:7E" | "00:1B:44" | "F4:8E:38" | "B8:AC:6F" => "Dell / PC",
        "3C:D9:2B" | "94:57:A5" | "A0:D3:C1" => "HP / HPE",
        "74:24:9F" | "2C:26:17" => "Starlink / SpaceX",
        "50:C7:BF" | "C0:25:E9" | "98:DA:C4" | "B0:BE:76" => "TP-Link",
        "00:1A:A1" | "00:26:CB" | "F4:CF:E2" => "Cisco",
        "D8:BB:C1" | "38:F9:D3" | "A8:64:F1" => "Intel / PC",
        _ => return None,
    };
    Some(v.to_string())
}

/// Fast parallel /24 subnet scanner using native Windows ICMP (runs in ~2-3 seconds)
pub async fn scan_subnet_24(
    subnet_input: &str,
    existing_hosts: HashSet<String>,
) -> Result<Vec<ScannedHost>, String> {
    let clean = subnet_input.trim().split('/').next().unwrap_or("").trim();
    let parts: Vec<&str> = clean.split('.').collect();
    if parts.len() < 3 {
        return Err("Subred inválida. Usa formato como 192.168.4.0/24".to_string());
    }
    let a: u8 = parts[0].parse().map_err(|_| "Subred inválida".to_string())?;
    let b: u8 = parts[1].parse().map_err(|_| "Subred inválida".to_string())?;
    let c: u8 = parts[2].parse().map_err(|_| "Subred inválida".to_string())?;
    let prefix = format!("{a}.{b}.{c}");

    let http_client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .unwrap_or_default();

    // Probe .1 .. .254 in parallel (batched semaphore of 64 concurrent native ICMP calls)
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(64));
    let mut handles = Vec::with_capacity(254);
    for last in 1u8..=254u8 {
        let ip = format!("{prefix}.{last}");
        let hc = http_client.clone();
        let permit_sem = sem.clone();
        handles.push(tokio::spawn(async move {
            let _permit = permit_sem.acquire_owned().await.ok()?;
            let res = run_probe(&ProbeKind::Icmp, &ip, None, 650, &hc).await;
            if res.ok {
                Some((ip, res.latency_ms.unwrap_or(1.0)))
            } else {
                None
            }
        }));
    }

    let mut alive: Vec<(String, f64)> = Vec::new();
    for h in handles {
        if let Ok(Some(item)) = h.await {
            alive.push(item);
        }
    }

    // Cross-reference with ARP table populated by the ICMP sweep
    let arp = read_arp_table();

    let mut results: Vec<ScannedHost> = alive
        .into_iter()
        .map(|(ip, lat)| {
            let mac = arp.get(&ip).cloned();
            let vendor = mac.as_deref().and_then(guess_vendor);
            let already_monitored = existing_hosts.contains(&ip);
            ScannedHost {
                ip,
                latency_ms: (lat * 10.0).round() / 10.0,
                mac,
                vendor,
                hostname: None,
                already_monitored,
            }
        })
        .collect();

    results.sort_by(|x, y| {
        let lx: u8 = x.ip.split('.').last().and_then(|s| s.parse().ok()).unwrap_or(0);
        let ly: u8 = y.ip.split('.').last().and_then(|s| s.parse().ok()).unwrap_or(0);
        lx.cmp(&ly)
    });

    Ok(results)
}
