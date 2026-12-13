use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

fn value_name(is_client_mode: bool) -> &'static str {
    if is_client_mode {
        "MonitorRTO-Cliente"
    } else {
        "MonitorRTO"
    }
}

pub fn get_autostart_enabled(is_client_mode: bool) -> bool {
    let name = value_name(is_client_mode);
    let mut cmd = Command::new("reg");
    cmd.args(["query", RUN_KEY, "/v", name]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.output().map(|o| o.status.success()).unwrap_or(false)
}

pub fn set_autostart_enabled(is_client_mode: bool, enabled: bool) -> Result<bool, String> {
    let name = value_name(is_client_mode);
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("No se pudo detectar la ruta del ejecutable: {e}"))?;
        let exe_str = format!("\"{}\"", exe.to_string_lossy());
        let mut cmd = Command::new("reg");
        cmd.args(["add", RUN_KEY, "/v", name, "/t", "REG_SZ", "/d", &exe_str, "/f"]);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let out = cmd
            .output()
            .map_err(|e| format!("Error escribiendo registro Windows: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("No se pudo activar arranque automático: {err}"));
        }
        Ok(true)
    } else {
        let mut cmd = Command::new("reg");
        cmd.args(["delete", RUN_KEY, "/v", name, "/f"]);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let _ = cmd.output();
        Ok(false)
    }
}
