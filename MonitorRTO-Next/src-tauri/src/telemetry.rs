use std::net::UdpSocket;

use chrono::Utc;
use sysinfo::{Disks, Networks, System};

use crate::models::ClientTelemetry;

pub fn collect_local_ips() -> Vec<String> {
    let mut ips = Vec::new();
    let networks = Networks::new_with_refreshed_list();
    for (_name, data) in &networks {
        for ip in data.ip_networks() {
            if ip.addr.is_ipv4() && !ip.addr.is_loopback() {
                let s = ip.addr.to_string();
                if !s.starts_with("169.254.") && !ips.contains(&s) {
                    ips.push(s);
                }
            }
        }
    }

    if ips.is_empty() {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect("8.8.8.8:80").is_ok() {
                if let Ok(local) = sock.local_addr() {
                    ips.push(local.ip().to_string());
                }
            }
        }
    }
    ips
}

pub fn collect_telemetry(node_id: &str, hostname: &str, is_relay: bool) -> ClientTelemetry {
    let mut sys = System::new();
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let cpu_pct = (sys.global_cpu_usage() * 10.0).round() / 10.0;
    let total_mem = sys.total_memory().max(1) as f64;
    let used_mem = sys.used_memory() as f64;
    let ram_pct = (((used_mem / total_mem) * 1000.0).round() / 10.0) as f32;

    let disks = Disks::new_with_refreshed_list();
    let (mut total_disk, mut avail_disk) = (0u64, 0u64);
    for d in &disks {
        total_disk = total_disk.saturating_add(d.total_space());
        avail_disk = avail_disk.saturating_add(d.available_space());
    }
    let disk_pct = if total_disk > 0 {
        let used = total_disk.saturating_sub(avail_disk) as f64;
        (((used / total_disk as f64) * 1000.0).round() / 10.0) as f32
    } else {
        0.0
    };

    ClientTelemetry {
        node_id: node_id.to_string(),
        hostname: hostname.to_string(),
        ips: collect_local_ips(),
        cpu_pct,
        ram_pct,
        disk_pct,
        uptime_sec: System::uptime(),
        is_relay,
        hops: 0,
        route: vec![hostname.to_string()],
        last_seen_at: Utc::now().to_rfc3339(),
        widget_open: true,
        widget_locked: false,
        widget_width: 0,
        widget_height: 0,
        local_devices: Vec::new(),
        is_online: true,
    }
}
