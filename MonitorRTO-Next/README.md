# Monitor RTO Next v3.0 — App de Escritorio (Tauri v2 + Rust + React)

Aplicación de escritorio nativa y 100% portable para Windows desarrollada para **Sysvencol, C.A.** usando **Tauri v2 (Rust + WebView2)**, **React 19**, **TypeScript**, **Tailwind CSS v4** y **SQLite (WAL)**.

Genera dos ejecutables independientes con iconos propios:
- **`MonitorRTO.exe`** — Estación central de monitoreo, diagrama, reportes, MikroTik y sincronización en la nube.
- **`MonitorRTO-Cliente.exe`** — Modo cliente ligero (Widget HUD flotante + sonda puente multi-segmento).

---

## Módulos Principales

| Módulo | Descripción |
|---|---|
| **Equipos en Vivo** | Tarjetas de estado en tiempo real, sparklines de latencia, soporte **Multi-IP** (`extra_hosts`), protocolos ICMP/TCP/HTTP/HTTPS/SSH, modo mantenimiento, diagnóstico rápido y escáner de red. |
| **Diagrama de Red** | Lienzo interactivo con zoom/paneo (trackpad y ratón), selección múltiple por recuadro (`V`), arrastre libre de tráilers/equipos/cables ortogonales, `Ctrl+Z`, pantalla completa, exportación PNG y **Exportar / Importar JSON**. |
| **Clientes LAN & Nube** | Red LAN "Tela de Araña" (`WS :7878` / `UDP :7879`), control remoto del Widget de cada PC cliente (abrir/cerrar, fijar, asignar perfil y plantillas), y sincronización automática con **Turso libSQL**. |
| **Widget Flotante HUD** | Semáforo de alto contraste (Verde / Amarillo latencia alta / Rojo caído), iconos siempre visibles, selector de IP por equipo, orden personalizable, diseño responsive ultra-compacto y **Plantillas Guardadas** reutilizables. |
| **Control MikroTik** | Monitoreo y gestión de interfaces, DHCP leases y telemetría de equipos RouterOS (ej. `L41G-2axD` en EDV-842). |
| **Reportes & PDF** | Historial de caídas, SLA diario, generación de **Reportes PDF** (semanal/mensual) y exportación CSV. |
| **Alertas & Arranque** | Alarma sonora local, alertas inmediatas por **Telegram** / Webhooks, resumen diario por correo vía **Resend** y arranque automático con Windows. |
| **Ubicaciones, Taladros y Sedes** | Gestión y edición en línea de campos, taladros y oficinas (incluyendo el taladro activo). |

---

## Modo 100% Portable

Al ejecutarse, la aplicación busca y almacena su base de datos SQLite junto al ejecutable:
- **Monitor:** `datos/monitor_rto.db`
- **Cliente:** `datos-cliente/monitor_rto_cliente.db`

Si `datos/` no existe en la primera ejecución y hay una base previa en `%APPDATA%\com.sysvencol.monitor-rto\`, la migra automáticamente. Esto permite copiar la carpeta completa en un pendrive o a otra PC conservando equipos, diagrama, plantillas y configuración.

---

## Requisitos de Desarrollo

- **Node.js 20+** y **pnpm 9+**
- **Rust (stable)** con toolchain `x86_64-pc-windows-msvc`
- **WebView2 Runtime** (incluido en Windows 11)

## Comandos de Desarrollo y Compilación

```powershell
# 1. Instalar dependencias frontend
pnpm install

# 2. Modo desarrollo con hot-reload
pnpm tauri dev

# 3. Compilar frontend de producción
pnpm build

# 4. Compilar ambos ejecutables standalone (con dist/ embebido)
Set-Location src-tauri
cargo build --release --bins --features tauri/custom-protocol
```

### Compilar con iconos propios diferenciados

Los iconos fuente se encuentran en `src-tauri/icons/`:
- **Monitor:** `icon-monitor.ico`, `monitor-icon.png`, `monitor-32x32.png`, `monitor-128x128.png`
- **Cliente:** `icon-cliente.ico`, `cliente-icon.png`, `cliente-32x32.png`, `cliente-128x128.png`

Para compilar cada binario con su propio icono embebido en Windows:
1. Copiar `icon-monitor.*` sobre `icon.ico` / `icon.png` / `32x32.png` / `128x128.png` y ejecutar `cargo build --release --bin MonitorRTO --features tauri/custom-protocol`.
2. Copiar `icon-cliente.*` sobre los mismos archivos y ejecutar `cargo build --release --bin MonitorRTO-Cliente --features tauri/custom-protocol`.
3. Restaurar `icon-monitor.*` como icono por defecto del proyecto.

---

## Configuración de Red y Certificado en Campo

El script [`release-exes/Configurar-MonitorRTO.bat`](./release-exes/Configurar-MonitorRTO.bat) (ejecutar como Administrador) realiza automáticamente:
1. Reglas de Firewall de Windows para `TCP 7878` (WebSocket Mesh), `UDP 7879` (Discovery) e `ICMPv4` (Ping).
2. Extracción e instalación del certificado Authenticode de `SVC APPs` directamente desde `MonitorRTO.exe` en `TrustedRoot` y `TrustedPublisher`.

---

## Variables de Entorno

Consulta [`.env.example`](./.env.example) para las variables opcionales de Turso, Resend, Telegram, Red LAN y MikroTik. Todas pueden configurarse también directamente desde la interfaz gráfica y se persisten en SQLite.
