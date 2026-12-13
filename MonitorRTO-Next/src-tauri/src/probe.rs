use std::net::{IpAddr, Ipv4Addr};
use std::time::{Duration, Instant};

use crate::models::ProbeKind;

#[derive(Debug, Clone)]
pub struct ProbeOutcome {
    pub ok: bool,
    pub latency_ms: Option<f64>,
    pub error: Option<String>,
    pub protocol: Option<String>,
}

/// Executes a network probe (Multi-protocol Auto, Native Windows ICMP, HTTPS, HTTP, SSH, TCP)
/// without spawning any external OS subprocesses.
/// For `Auto` and `Icmp`, if ICMP is blocked across VLANs/firewalls, automatically falls back
/// to parallel service probes (HTTPS 443, HTTP 80, SSH 22, RDP 3389, SMB 445, WinBox 8291, 8080, 502, 554).
pub async fn run_probe(
    kind: &ProbeKind,
    host: &str,
    port: Option<u16>,
    timeout_ms: u64,
    http_client: &reqwest::Client,
) -> ProbeOutcome {
    let timeout = Duration::from_millis(timeout_ms.clamp(250, 15_000));
    match kind {
        ProbeKind::Auto | ProbeKind::Icmp => probe_smart_multi(host, port, timeout).await,
        ProbeKind::Https => probe_http(host, Some(port.unwrap_or(443)), true, timeout, http_client).await,
        ProbeKind::Http => probe_http(host, port, false, timeout, http_client).await,
        ProbeKind::Ssh => probe_tcp_named(host, port.unwrap_or(22), "SSH", timeout).await,
        ProbeKind::Tcp => {
            let p = port.unwrap_or(80);
            probe_tcp_named(host, p, &format!("TCP:{p}"), timeout).await
        }
    }
}

/// Fast multi-protocol check: tries ICMP first; if blocked/timeout across segments,
/// races HTTPS, HTTP, SSH, RDP, SMB, WinBox, HTTP-Alt, Modbus, RTSP in parallel.
async fn probe_smart_multi(host: &str, custom_port: Option<u16>, timeout: Duration) -> ProbeOutcome {
    let icmp_timeout = Duration::from_millis((timeout.as_millis() as u64).min(900));
    let icmp_res = probe_icmp(host, icmp_timeout).await;
    if icmp_res.ok {
        return icmp_res;
    }

    // Parallel fallback across common cross-segment reachable protocols
    let mut targets: Vec<(u16, &'static str)> = vec![
        (443, "HTTPS"),
        (80, "HTTP"),
        (22, "SSH"),
        (3389, "RDP"),
        (445, "SMB"),
        (8291, "WinBox"),
        (8080, "HTTP:8080"),
        (502, "Modbus"),
        (554, "RTSP"),
    ];
    if let Some(cp) = custom_port {
        if !targets.iter().any(|(p, _)| *p == cp) {
            targets.insert(0, (cp, "TCP"));
        }
    }

    let tcp_timeout = Duration::from_millis((timeout.as_millis() as u64).min(1100));
    let host_owned = host.trim().to_string();

    let (tx, mut rx) = tokio::sync::mpsc::channel::<ProbeOutcome>(targets.len());
    for (p, label) in targets {
        let h = host_owned.clone();
        let tx_c = tx.clone();
        tokio::spawn(async move {
            let res = probe_tcp_named(&h, p, label, tcp_timeout).await;
            if res.ok {
                let _ = tx_c.send(res).await;
            }
        });
    }
    drop(tx);

    if let Some(first_ok) = rx.recv().await {
        return first_ok;
    }

    ProbeOutcome {
        ok: false,
        latency_ms: None,
        error: icmp_res
            .error
            .or_else(|| Some("Sin respuesta (ICMP/HTTPS/HTTP/SSH/RDP)".to_string())),
        protocol: None,
    }
}

async fn resolve_ipv4(host: &str) -> Result<Ipv4Addr, String> {
    if let Ok(ip) = host.trim().parse::<Ipv4Addr>() {
        return Ok(ip);
    }
    let lookup_target = format!("{}:0", host.trim());
    let addrs = tokio::net::lookup_host(lookup_target)
        .await
        .map_err(|e| format!("DNS error: {e}"))?;
    for addr in addrs {
        if let IpAddr::V4(v4) = addr.ip() {
            return Ok(v4);
        }
    }
    Err("No se resolvió dirección IPv4".to_string())
}

#[cfg(windows)]
async fn probe_icmp(host: &str, timeout: Duration) -> ProbeOutcome {
    let ip = match resolve_ipv4(host).await {
        Ok(ip) => ip,
        Err(err) => {
            return ProbeOutcome {
                ok: false,
                latency_ms: None,
                error: Some(err),
                protocol: None,
            }
        }
    };

    let timeout_ms = timeout.as_millis() as u32;
    let res = tokio::task::spawn_blocking(move || windows_icmp_echo(ip, timeout_ms)).await;

    match res {
        Ok(outcome) => outcome,
        Err(e) => ProbeOutcome {
            ok: false,
            latency_ms: None,
            error: Some(format!("Task error: {e}")),
            protocol: None,
        },
    }
}

#[cfg(windows)]
fn windows_icmp_echo(ip: Ipv4Addr, timeout_ms: u32) -> ProbeOutcome {
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho, ICMP_ECHO_REPLY, IP_SUCCESS,
    };

    unsafe {
        let handle = IcmpCreateFile();
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            return ProbeOutcome {
                ok: false,
                latency_ms: None,
                error: Some("IcmpCreateFile falló".to_string()),
                protocol: None,
            };
        }

        let payload: [u8; 32] = *b"SYSVENCOL_RTO_NETWORK_MONITOR_V2";
        let reply_size = std::mem::size_of::<ICMP_ECHO_REPLY>() + payload.len() + 16;
        let mut reply_buf = vec![0u8; reply_size];

        let dest_addr = u32::from_ne_bytes(ip.octets());

        let start = Instant::now();
        let count = IcmpSendEcho(
            handle,
            dest_addr,
            payload.as_ptr() as *const _,
            payload.len() as u16,
            std::ptr::null(),
            reply_buf.as_mut_ptr() as *mut _,
            reply_size as u32,
            timeout_ms,
        );
        let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

        IcmpCloseHandle(handle);

        if count > 0 {
            let reply = &*(reply_buf.as_ptr() as *const ICMP_ECHO_REPLY);
            if reply.Status == IP_SUCCESS {
                let rtt = if reply.RoundTripTime == 0 {
                    (elapsed_ms * 10.0).round() / 10.0
                } else {
                    reply.RoundTripTime as f64
                };
                return ProbeOutcome {
                    ok: true,
                    latency_ms: Some(rtt.max(0.1)),
                    error: None,
                    protocol: Some("ICMP".to_string()),
                };
            } else {
                return ProbeOutcome {
                    ok: false,
                    latency_ms: None,
                    error: Some(format!("ICMP status {}", reply.Status)),
                    protocol: None,
                };
            }
        }

        ProbeOutcome {
            ok: false,
            latency_ms: None,
            error: Some("Sin respuesta".to_string()),
            protocol: None,
        }
    }
}

#[cfg(not(windows))]
async fn probe_icmp(host: &str, timeout: Duration) -> ProbeOutcome {
    probe_tcp_named(host, 80, "HTTP", timeout).await
}

async fn probe_tcp_named(
    host: &str,
    port: u16,
    label: &str,
    timeout: Duration,
) -> ProbeOutcome {
    let addr = format!("{}:{}", host.trim(), port);
    let start = Instant::now();
    match tokio::time::timeout(timeout, tokio::net::TcpStream::connect(&addr)).await {
        Ok(Ok(_stream)) => {
            let ms = (start.elapsed().as_secs_f64() * 10000.0).round() / 10.0;
            ProbeOutcome {
                ok: true,
                latency_ms: Some(ms.max(0.1)),
                error: None,
                protocol: Some(label.to_string()),
            }
        }
        Ok(Err(e)) => ProbeOutcome {
            ok: false,
            latency_ms: None,
            error: Some(format!("{label}:{port} {e}")),
            protocol: None,
        },
        Err(_) => ProbeOutcome {
            ok: false,
            latency_ms: None,
            error: Some(format!("{label}:{port} Timeout")),
            protocol: None,
        },
    }
}

async fn probe_http(
    host: &str,
    port: Option<u16>,
    force_https: bool,
    timeout: Duration,
    client: &reqwest::Client,
) -> ProbeOutcome {
    let trimmed = host.trim();
    let url = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if let Some(p) = port {
        let scheme = if force_https || p == 443 { "https" } else { "http" };
        format!("{scheme}://{trimmed}:{p}")
    } else if force_https {
        format!("https://{trimmed}")
    } else {
        format!("http://{trimmed}")
    };

    let proto = if url.starts_with("https://") {
        "HTTPS"
    } else {
        "HTTP"
    };

    let start = Instant::now();
    match client.get(&url).timeout(timeout).send().await {
        Ok(resp) => {
            let ms = (start.elapsed().as_secs_f64() * 10000.0).round() / 10.0;
            if resp.status().is_success() || resp.status().is_redirection() || resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
                ProbeOutcome {
                    ok: true,
                    latency_ms: Some(ms.max(0.1)),
                    error: None,
                    protocol: Some(proto.to_string()),
                }
            } else {
                ProbeOutcome {
                    ok: false,
                    latency_ms: Some(ms),
                    error: Some(format!("{proto} {}", resp.status().as_u16())),
                    protocol: None,
                }
            }
        }
        Err(e) => ProbeOutcome {
            ok: false,
            latency_ms: None,
            error: Some(if e.is_timeout() {
                format!("{proto} Timeout")
            } else {
                format!("Sin respuesta {proto}")
            }),
            protocol: None,
        },
    }
}
