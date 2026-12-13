use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::models::AppSettings;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InfisicalSyncReport {
    pub loaded_keys: Vec<String>,
    pub source: String,
    pub environment: String,
}

#[derive(Deserialize)]
struct UniversalAuthResp {
    #[serde(rename = "accessToken")]
    access_token: String,
}

#[derive(Deserialize)]
struct SecretsListResp {
    secrets: Vec<SecretItem>,
}

#[derive(Deserialize)]
struct SecretItem {
    #[serde(rename = "secretKey")]
    secret_key: String,
    #[serde(rename = "secretValue")]
    secret_value: String,
}

/// Reads key=value pairs from an optional `.env` file located next to the executable
/// or in the current working directory. Never fails if the file does not exist.
pub fn load_local_dotenv() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(".env"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".env"));
    }

    for path in candidates {
        if let Ok(raw) = std::fs::read_to_string(&path) {
            for line in raw.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                let cleaned = trimmed.strip_prefix("export ").unwrap_or(trimmed);
                if let Some((k, v)) = cleaned.split_once('=') {
                    let key = k.trim().to_string();
                    let mut val = v.trim().to_string();
                    if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                        || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
                    {
                        val = val[1..val.len() - 1].to_string();
                    }
                    if !key.is_empty() {
                        map.entry(key).or_insert(val);
                    }
                }
            }
        }
    }
    map
}

fn env_or_dotenv(dotenv: &HashMap<String, String>, key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .or_else(|| dotenv.get(key).cloned())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Hydrates `AppSettings` from OS environment variables and optional local `.env` file.
/// Returns the list of keys applied (never returns secret values).
pub fn apply_env_overrides(settings: &mut AppSettings) -> Vec<String> {
    let dotenv = load_local_dotenv();
    let mut map: HashMap<String, String> = HashMap::new();
    let keys = [
        "INFISICAL_URL",
        "INFISICAL_PROJECT_ID",
        "INFISICAL_ENV",
        "INFISICAL_ENVIRONMENT",
        "INFISICAL_CLIENT_ID",
        "INFISICAL_CLIENT_SECRET",
        "TURSO_DATABASE_URL",
        "TURSO_AUTH_TOKEN",
        "MESH_TOKEN",
        "MESH_PORT",
        "MESH_PEERS",
        "RESEND_API_KEY",
        "DAILY_EMAIL_FROM",
        "DAILY_EMAIL_TO",
        "TELEGRAM_BOT_TOKEN",
        "TELEGRAM_CHAT_ID",
        "MIKROTIK_HOST",
        "MIKROTIK_USER",
        "MIKROTIK_PASSWORD",
        "WEBHOOK_URL",
        "NEXT_PUBLIC_APP_URL",
        "APP_URL",
    ];

    for k in keys {
        if let Some(val) = env_or_dotenv(&dotenv, k) {
            map.insert(k.to_string(), val);
        }
    }

    if let Some(v) = map.get("INFISICAL_URL") {
        settings.infisical_url = v.clone();
    }
    if let Some(v) = map.get("INFISICAL_PROJECT_ID") {
        settings.infisical_project_id = v.clone();
    }
    if let Some(v) = map
        .get("INFISICAL_ENV")
        .or_else(|| map.get("INFISICAL_ENVIRONMENT"))
    {
        settings.infisical_environment = v.clone();
    }
    if let Some(v) = map.get("INFISICAL_CLIENT_ID") {
        settings.infisical_client_id = v.clone();
    }
    if let Some(v) = map.get("INFISICAL_CLIENT_SECRET") {
        settings.infisical_client_secret = v.clone();
    }
    if !settings.infisical_client_id.trim().is_empty()
        && !settings.infisical_client_secret.trim().is_empty()
        && !settings.infisical_project_id.trim().is_empty()
    {
        settings.infisical_enabled = true;
    }

    apply_secret_map(settings, &map)
}

/// Maps fetched secret keys into `AppSettings` and returns the list of keys applied.
pub fn apply_secret_map(
    settings: &mut AppSettings,
    secrets: &HashMap<String, String>,
) -> Vec<String> {
    let mut loaded: Vec<String> = Vec::new();

    if let Some(v) = secrets.get("TURSO_DATABASE_URL").filter(|s| !s.is_empty()) {
        settings.turso_url = v.clone();
        loaded.push("TURSO_DATABASE_URL".to_string());
    }
    if let Some(v) = secrets.get("TURSO_AUTH_TOKEN").filter(|s| !s.is_empty()) {
        settings.turso_auth_token = v.clone();
        loaded.push("TURSO_AUTH_TOKEN".to_string());
    }
    if !settings.turso_url.trim().is_empty() && !settings.turso_auth_token.trim().is_empty() {
        if secrets.contains_key("TURSO_DATABASE_URL") || secrets.contains_key("TURSO_AUTH_TOKEN") {
            settings.turso_enabled = true;
        }
    }
    if let Some(v) = secrets.get("MESH_TOKEN").filter(|s| !s.is_empty()) {
        settings.mesh_token = v.clone();
        loaded.push("MESH_TOKEN".to_string());
    }
    if let Some(v) = secrets.get("MESH_PORT").filter(|s| !s.is_empty()) {
        if let Ok(port) = v.parse::<u16>() {
            if port >= 1024 {
                settings.mesh_port = port;
                loaded.push("MESH_PORT".to_string());
            }
        }
    }
    if let Some(v) = secrets.get("MESH_PEERS").filter(|s| !s.is_empty()) {
        let peers: Vec<String> = v
            .split(|c| c == ',' || c == ';' || c == '\n')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if !peers.is_empty() {
            settings.client_peers = peers;
            loaded.push("MESH_PEERS".to_string());
        }
    }
    if let Some(v) = secrets.get("RESEND_API_KEY").filter(|s| !s.is_empty()) {
        settings.daily_email_resend_key = v.clone();
        loaded.push("RESEND_API_KEY".to_string());
    }
    if let Some(v) = secrets.get("DAILY_EMAIL_FROM").filter(|s| !s.is_empty()) {
        settings.daily_email_from = v.clone();
        loaded.push("DAILY_EMAIL_FROM".to_string());
    }
    if let Some(v) = secrets.get("DAILY_EMAIL_TO").filter(|s| !s.is_empty()) {
        settings.daily_email_to = v.clone();
        loaded.push("DAILY_EMAIL_TO".to_string());
    }
    if let Some(v) = secrets.get("TELEGRAM_BOT_TOKEN").filter(|s| !s.is_empty()) {
        settings.telegram_bot_token = v.clone();
        loaded.push("TELEGRAM_BOT_TOKEN".to_string());
    }
    if let Some(v) = secrets.get("TELEGRAM_CHAT_ID").filter(|s| !s.is_empty()) {
        settings.telegram_chat_id = v.clone();
        loaded.push("TELEGRAM_CHAT_ID".to_string());
    }
    if let Some(v) = secrets.get("MIKROTIK_HOST").filter(|s| !s.is_empty()) {
        settings.mikrotik_host = v.clone();
        loaded.push("MIKROTIK_HOST".to_string());
    }
    if let Some(v) = secrets.get("MIKROTIK_USER").filter(|s| !s.is_empty()) {
        settings.mikrotik_user = v.clone();
        loaded.push("MIKROTIK_USER".to_string());
    }
    if let Some(v) = secrets.get("MIKROTIK_PASSWORD").filter(|s| !s.is_empty()) {
        settings.mikrotik_password = v.clone();
        loaded.push("MIKROTIK_PASSWORD".to_string());
    }
    if let Some(v) = secrets.get("WEBHOOK_URL").filter(|s| !s.is_empty()) {
        settings.webhook_url = v.clone();
        loaded.push("WEBHOOK_URL".to_string());
    }
    if let Some(v) = secrets
        .get("NEXT_PUBLIC_APP_URL")
        .or_else(|| secrets.get("APP_URL"))
        .filter(|s| !s.is_empty())
    {
        settings.app_url = v.clone();
        loaded.push("NEXT_PUBLIC_APP_URL".to_string());
    }

    loaded
}

/// Authenticates with Infisical Universal Auth and pulls secrets for the configured project/environment.
pub async fn fetch_secrets_from_infisical(
    settings: &AppSettings,
) -> Result<HashMap<String, String>, String> {
    let base = settings.infisical_url.trim().trim_end_matches('/');
    let base_url = if base.is_empty() {
        "https://app.infisical.com"
    } else {
        base
    };
    let project_id = settings.infisical_project_id.trim();
    let env_slug = if settings.infisical_environment.trim().is_empty() {
        "prod"
    } else {
        settings.infisical_environment.trim()
    };
    let client_id = settings.infisical_client_id.trim();
    let client_secret = settings.infisical_client_secret.trim();

    if project_id.is_empty() || client_id.is_empty() || client_secret.is_empty() {
        return Err(
            "Configura Project ID, Client ID y Client Secret de Infisical Universal Auth."
                .to_string(),
        );
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {e}"))?;

    // 1. Exchange Universal Auth credentials for short-lived access token
    let login_url = format!("{base_url}/api/v1/auth/universal-auth/login");
    let login_resp = client
        .post(&login_url)
        .json(&serde_json::json!({
            "clientId": client_id,
            "clientSecret": client_secret,
        }))
        .send()
        .await
        .map_err(|e| format!("Error conectando a Infisical ({base_url}): {e}"))?;

    if !login_resp.status().is_success() {
        let status = login_resp.status().as_u16();
        return Err(format!(
            "Infisical rechazó las credenciales Universal Auth (HTTP {status})."
        ));
    }

    let auth_data: UniversalAuthResp = login_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida de Infisical auth: {e}"))?;

    // 2. Fetch raw secrets from workspaceId + environment
    let secrets_url = format!(
        "{base_url}/api/v3/secrets/raw?workspaceId={project_id}&environment={env_slug}&secretPath=%2F"
    );
    let secrets_resp = client
        .get(&secrets_url)
        .header("Authorization", format!("Bearer {}", auth_data.access_token))
        .send()
        .await
        .map_err(|e| format!("Error leyendo secretos de Infisical: {e}"))?;

    if !secrets_resp.status().is_success() {
        let status = secrets_resp.status().as_u16();
        return Err(format!(
            "Infisical rechazó la lectura de secretos en '{env_slug}' (HTTP {status})."
        ));
    }

    let list: SecretsListResp = secrets_resp
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida de secretos Infisical: {e}"))?;

    let mut map = HashMap::new();
    for item in list.secrets {
        let k = item.secret_key.trim().to_string();
        let v = item.secret_value.trim().to_string();
        if !k.is_empty() {
            map.insert(k, v);
        }
    }

    Ok(map)
}
