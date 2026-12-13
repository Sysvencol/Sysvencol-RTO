use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::models::AppSettings;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MikrotikRule {
    pub id: String,
    pub kind: String, // "bridge_filter" | "firewall_filter"
    pub chain: String,
    pub action: String,
    pub comment: String,
    pub target: String, // src-address or src-mac-address
    pub disabled: bool,
    pub is_master_switch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MikrotikLease {
    pub id: String,
    pub address: String,
    pub mac_address: String,
    pub host_name: String,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MikrotikOverview {
    pub connected: bool,
    pub router_host: String,
    pub bridge_rules: Vec<MikrotikRule>,
    pub firewall_rules: Vec<MikrotikRule>,
    pub leases: Vec<MikrotikLease>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMikrotikRuleInput {
    /// "internet_ip" (firewall forward drop by IP) | "bridge_mac" (link MAC to INTERRUPTOR-PCS)
    pub mode: String,
    pub comment: String,
    pub target: String, // IPv4 for internet_ip, MAC for bridge_mac
    pub start_blocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMikrotikRuleInput {
    pub kind: String, // "bridge_filter" | "firewall_filter"
    pub rule_id: String,
    pub comment: String,
    pub target: String,
    pub disabled: bool,
}

fn build_base_url(settings: &AppSettings) -> Result<String, String> {
    let host = settings.mikrotik_host.trim();
    if host.is_empty() {
        return Err("Configura la IP del MikroTik (ej. 192.168.4.1).".to_string());
    }
    let scheme = if settings.mikrotik_use_https { "https" } else { "http" };
    let clean = host
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/');
    Ok(format!("{scheme}://{clean}/rest"))
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {e}"))
}

fn parse_bool(val: Option<&serde_json::Value>) -> bool {
    match val {
        Some(serde_json::Value::Bool(b)) => *b,
        Some(serde_json::Value::String(s)) => s.eq_ignore_ascii_case("true") || s == "yes",
        _ => false,
    }
}

fn str_field(obj: &serde_json::Value, key: &str) -> String {
    obj.get(key)
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn normalize_mac_mask(raw: &str) -> String {
    let clean = raw.trim().to_uppercase();
    if clean.contains('/') {
        clean
    } else if !clean.is_empty() {
        format!("{clean}/FF:FF:FF:FF:FF:FF")
    } else {
        clean
    }
}

pub async fn fetch_rules(settings: &AppSettings) -> Result<MikrotikOverview, String> {
    let base = build_base_url(settings)?;
    let client = build_client()?;
    let user = settings.mikrotik_user.trim();
    let pass = &settings.mikrotik_password;

    if user.is_empty() {
        return Err("Configura el usuario de MikroTik (ej. admin).".to_string());
    }

    // 1. Fetch /interface/bridge/filter
    let bridge_url = format!("{base}/interface/bridge/filter");
    let bridge_resp = client
        .get(&bridge_url)
        .basic_auth(user, Some(pass))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar a MikroTik ({}): {e}", settings.mikrotik_host))?;

    if !bridge_resp.status().is_success() {
        let code = bridge_resp.status().as_u16();
        return Err(match code {
            401 => "Credenciales de MikroTik incorrectas (HTTP 401).".to_string(),
            404 => "REST API no encontrada. Verifica que RouterOS 7 tenga el servicio www/www-ssl habilitado.".to_string(),
            _ => format!("MikroTik respondió HTTP {code} al leer bridge/filter."),
        });
    }

    let bridge_json: Vec<serde_json::Value> = bridge_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida de bridge/filter: {e}"))?;

    let bridge_rules: Vec<MikrotikRule> = bridge_json
        .into_iter()
        .map(|item| {
            let chain = str_field(&item, "chain");
            let comment = str_field(&item, "comment");
            let action = str_field(&item, "action");
            let mac = str_field(&item, "src-mac-address");
            let is_master = chain.eq_ignore_ascii_case("INTERRUPTOR-PCS")
                || comment.to_uppercase().contains("CORTAR RED");
            MikrotikRule {
                id: str_field(&item, ".id"),
                kind: "bridge_filter".to_string(),
                chain,
                action,
                comment,
                target: mac,
                disabled: parse_bool(item.get("disabled")),
                is_master_switch: is_master,
            }
        })
        .collect();

    // 2. Fetch /ip/firewall/filter (non-defconf control rules)
    let fw_url = format!("{base}/ip/firewall/filter");
    let fw_resp = client
        .get(&fw_url)
        .basic_auth(user, Some(pass))
        .send()
        .await
        .map_err(|e| format!("Error leyendo ip/firewall/filter: {e}"))?;

    let mut firewall_rules = Vec::new();
    if fw_resp.status().is_success() {
        if let Ok(fw_json) = fw_resp.json::<Vec<serde_json::Value>>().await {
            for item in fw_json {
                let comment = str_field(&item, "comment");
                let action = str_field(&item, "action");
                let src = str_field(&item, "src-address");
                if comment.starts_with("defconf:") {
                    continue;
                }
                if !comment.is_empty() || !src.is_empty() || action == "drop" {
                    firewall_rules.push(MikrotikRule {
                        id: str_field(&item, ".id"),
                        kind: "firewall_filter".to_string(),
                        chain: str_field(&item, "chain"),
                        action,
                        comment,
                        target: src,
                        disabled: parse_bool(item.get("disabled")),
                        is_master_switch: false,
                    });
                }
            }
        }
    }

    // 3. Fetch /ip/dhcp-server/lease so operator can pick PCs in 1 click
    let leases_url = format!("{base}/ip/dhcp-server/lease");
    let mut leases = Vec::new();
    if let Ok(lease_resp) = client
        .get(&leases_url)
        .basic_auth(user, Some(pass))
        .send()
        .await
    {
        if lease_resp.status().is_success() {
            if let Ok(lease_json) = lease_resp.json::<Vec<serde_json::Value>>().await {
                for item in lease_json {
                    let address = str_field(&item, "address");
                    let mac_address = str_field(&item, "mac-address");
                    if address.is_empty() && mac_address.is_empty() {
                        continue;
                    }
                    leases.push(MikrotikLease {
                        id: str_field(&item, ".id"),
                        address,
                        mac_address,
                        host_name: str_field(&item, "host-name"),
                        comment: str_field(&item, "comment"),
                    });
                }
            }
        }
    }

    Ok(MikrotikOverview {
        connected: true,
        router_host: settings.mikrotik_host.clone(),
        bridge_rules,
        firewall_rules,
        leases,
    })
}

pub async fn set_rule_disabled(
    settings: &AppSettings,
    kind: &str,
    rule_id: &str,
    disabled: bool,
) -> Result<(), String> {
    let base = build_base_url(settings)?;
    let client = build_client()?;
    let user = settings.mikrotik_user.trim();
    let pass = &settings.mikrotik_password;

    let path = match kind {
        "bridge_filter" => "interface/bridge/filter",
        "firewall_filter" => "ip/firewall/filter",
        _ => return Err(format!("Tipo de regla no soportado: {kind}")),
    };

    let url = format!("{base}/{path}/{rule_id}");
    let body = serde_json::json!({
        "disabled": if disabled { "true" } else { "false" }
    });

    let resp = client
        .patch(&url)
        .basic_auth(user, Some(pass))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error actualizando regla en MikroTik: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("MikroTik rechazó el cambio (HTTP {status}): {text}"));
    }

    Ok(())
}

pub async fn create_rule(
    settings: &AppSettings,
    input: &CreateMikrotikRuleInput,
) -> Result<(), String> {
    let base = build_base_url(settings)?;
    let client = build_client()?;
    let user = settings.mikrotik_user.trim();
    let pass = &settings.mikrotik_password;

    let target = input.target.trim();
    if target.is_empty() {
        return Err("Ingresa una IP o dirección MAC válida.".to_string());
    }

    let comment = input.comment.trim();
    let disabled_str = if input.start_blocked { "false" } else { "true" };

    match input.mode.as_str() {
        "internet_ip" => {
            // Find fasttrack rule ID so our drop rule is placed BEFORE fasttrack!
            let fw_url = format!("{base}/ip/firewall/filter");
            let mut place_before: Option<String> = None;
            if let Ok(resp) = client.get(&fw_url).basic_auth(user, Some(pass)).send().await {
                if let Ok(items) = resp.json::<Vec<serde_json::Value>>().await {
                    for item in items {
                        if str_field(&item, "action") == "fasttrack-connection" {
                            let id = str_field(&item, ".id");
                            if !id.is_empty() {
                                place_before = Some(id);
                                break;
                            }
                        }
                    }
                }
            }

            let mut body = serde_json::Map::new();
            body.insert("chain".into(), "forward".into());
            body.insert("action".into(), "drop".into());
            body.insert("src-address".into(), target.into());
            body.insert(
                "comment".into(),
                if comment.is_empty() {
                    format!("BLOQUEAR_INTERNET ({target})").into()
                } else {
                    comment.into()
                },
            );
            body.insert("disabled".into(), disabled_str.into());
            if let Some(before_id) = place_before {
                body.insert("place-before".into(), before_id.into());
            }

            let resp = client
                .put(&fw_url)
                .basic_auth(user, Some(pass))
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Error creando regla de firewall: {e}"))?;

            if !resp.status().is_success() {
                let code = resp.status().as_u16();
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("MikroTik rechazó la regla (HTTP {code}): {txt}"));
            }
            Ok(())
        }
        "bridge_mac" => {
            // Creates both input (-> Router) and forward (-> Internet) jump rules into INTERRUPTOR-PCS
            let bridge_url = format!("{base}/interface/bridge/filter");
            let mac_masked = normalize_mac_mask(target);
            let label = if comment.is_empty() { target } else { comment };
            let jump_disabled = "false"; // Jump rules are active so the master switch controls them

            let pairs = [
                ("input", format!("{label} -> Router")),
                ("forward", format!("{label} -> Internet")),
            ];

            for (chain, rule_comment) in pairs {
                let body = serde_json::json!({
                    "chain": chain,
                    "action": "jump",
                    "jump-target": "INTERRUPTOR-PCS",
                    "src-mac-address": mac_masked,
                    "comment": rule_comment,
                    "disabled": jump_disabled,
                });

                let resp = client
                    .put(&bridge_url)
                    .basic_auth(user, Some(pass))
                    .json(&body)
                    .send()
                    .await
                    .map_err(|e| format!("Error creando regla bridge ({chain}): {e}"))?;

                if !resp.status().is_success() {
                    let code = resp.status().as_u16();
                    let txt = resp.text().await.unwrap_or_default();
                    return Err(format!(
                        "MikroTik rechazó la regla bridge {chain} (HTTP {code}): {txt}"
                    ));
                }
            }
            Ok(())
        }
        other => Err(format!("Modo de regla desconocido: {other}")),
    }
}

pub async fn update_rule(
    settings: &AppSettings,
    input: &UpdateMikrotikRuleInput,
) -> Result<(), String> {
    let base = build_base_url(settings)?;
    let client = build_client()?;
    let user = settings.mikrotik_user.trim();
    let pass = &settings.mikrotik_password;

    let (path, target_key, target_val) = match input.kind.as_str() {
        "firewall_filter" => ("ip/firewall/filter", "src-address", input.target.trim().to_string()),
        "bridge_filter" => (
            "interface/bridge/filter",
            "src-mac-address",
            normalize_mac_mask(&input.target),
        ),
        _ => return Err(format!("Tipo de regla no soportado: {}", input.kind)),
    };

    let mut body = serde_json::Map::new();
    body.insert("comment".into(), input.comment.trim().into());
    body.insert(
        "disabled".into(),
        (if input.disabled { "true" } else { "false" }).into(),
    );
    if !target_val.is_empty() {
        body.insert(target_key.into(), target_val.into());
    }

    let url = format!("{base}/{path}/{}", input.rule_id);
    let resp = client
        .patch(&url)
        .basic_auth(user, Some(pass))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Error modificando regla en MikroTik: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("MikroTik rechazó la modificación (HTTP {code}): {txt}"));
    }

    Ok(())
}

pub async fn delete_rule(
    settings: &AppSettings,
    kind: &str,
    rule_id: &str,
) -> Result<(), String> {
    let base = build_base_url(settings)?;
    let client = build_client()?;
    let user = settings.mikrotik_user.trim();
    let pass = &settings.mikrotik_password;

    let path = match kind {
        "bridge_filter" => "interface/bridge/filter",
        "firewall_filter" => "ip/firewall/filter",
        _ => return Err(format!("Tipo de regla no soportado: {kind}")),
    };

    let url = format!("{base}/{path}/{rule_id}");
    let resp = client
        .delete(&url)
        .basic_auth(user, Some(pass))
        .send()
        .await
        .map_err(|e| format!("Error eliminando regla en MikroTik: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("MikroTik rechazó la eliminación (HTTP {code}): {txt}"));
    }

    Ok(())
}
