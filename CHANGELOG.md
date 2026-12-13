# Changelog — Sysvencol Monitor RTO

Registro oficial de cambios de **Monitor RTO** (`MonitorRTO.exe`, `MonitorRTO-Cliente.exe` y `MonitorRTO-Web`) para llevar control en campo y decidir rápidamente **si vale la pena actualizar o reinstalar** en los equipos ya desplegados.

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

---

## Guía de Decisión: ¿Vale la pena reinstalar?

Cada versión indica el nivel de prioridad de actualización por ejecutable:

| Etiqueta | Significado | Acción en campo |
| :--- | :--- | :--- |
| 🔴 **Obligatoria** | Corrección crítica, fallo de seguridad, pérdida de datos o incompatibilidad de protocolo Mesh/DB. | Actualizar lo antes posible en todos los equipos afectados. |
| 🟡 **Recomendada** | Mejoras funcionales importantes o correcciones de errores molestos en operación diaria. | Actualizar en la próxima ventana de mantenimiento o visita al taladro. |
| 🟢 **Opcional** | Ajustes visuales, optimizaciones menores o funciones que no afectan la operación actual. | Puede esperar a la próxima actualización planificada. |
| ⚪ **No requiere** | Cambios solo en `MonitorRTO-Web`, documentación, scripts auxiliares o el otro binario. | No es necesario tocar el ejecutable en las PCs. |

---

## Versión Instalada Actualmente (Línea Base)

| Componente | Versión actual | Fecha | Estado en equipos |
| :--- | :---: | :---: | :--- |
| **`MonitorRTO.exe`** | `2.0.0` | 2026-12-13 | Instalado en PC Monitor (línea base) |
| **`MonitorRTO-Cliente.exe`** | `2.0.0` | 2026-12-13 | Instalado en PCs Cliente / Puente (línea base) |
| **`MonitorRTO-Web`** | `2.0.0` | 2026-12-13 | Desplegado en Vercel (`rto.sysvencol.com`) |

> **Nota de versionado:** Los manifiestos técnicos (`package.json`, `Cargo.toml` y `tauri.conf.json`) declaran la versión `2.0.0`. Se toma esta como línea base inicial para futuros incrementos (`2.0.1`, `2.1.0`, etc.).

---

## [Sin publicar]

### Impacto previsto para reinstalación
- **`MonitorRTO.exe`:** _Pendiente_
- **`MonitorRTO-Cliente.exe`:** _Pendiente_
- **`MonitorRTO-Web`:** _Pendiente_

### Agregado
- Documento `CHANGELOG.md` para control de versiones y criterio de reinstalación en campo.

### Cambiado
- _Sin cambios aún._

### Corregido
- _Sin cambios aún._

---

## [2.0.0] — 2026-12-13 (Línea Base Inicial en Campo)

### Resumen de reinstalación
- **`MonitorRTO.exe`:** 🟢 **Base instalada** — No requiere reinstalar si ya tienes esta compilación (`4d65472`).
- **`MonitorRTO-Cliente.exe`:** 🟢 **Base instalada** — No requiere reinstalar si ya tienes esta compilación (`4d65472`).
- **`MonitorRTO-Web`:** ⚪ **No requiere reinstalación en PCs** — Se despliega de forma independiente en Vercel (`714da32`).

### Agregado

#### `MonitorRTO.exe` (App de Escritorio — Monitor Central)
- Aplicación portable en **Tauri v2 (Rust + WebView2)** + **React 19** + **Tailwind CSS v4** + **SQLite (WAL)** (`datos/monitor_rto.db`).
- Migración automática desde `%APPDATA%\com.sysvencol.monitor-rto\` si no existe `datos/` junto al ejecutable.
- Motor concurrente **Multi-Protocolo** (`ICMP` nativo de Windows, `TCP`, `HTTP/HTTPS`, `SSH`) con soporte **Multi-IP** (`extra_hosts`).
- **Red LAN "Tela de Araña"** (`WS :7878` / `UDP :7879`) para descubrir y coordinar clientes puente y operadores.
- **Diagrama de red interactivo** con zoom/paneo, selección múltiple (`V`), rutas ortogonales editables, `Ctrl+Z`, pantalla completa, exportación PNG y **Exportar / Importar JSON**.
- **Control MikroTik** (interfaces, DHCP leases, tráfico y diagnóstico RouterOS).
- **Gestión jerárquica** de Ubicaciones/Campos y Taladros/Sedes.
- **Alertas y reportes:** alarma sonora, Telegram, Webhooks, resumen diario por **Resend**, exportación **PDF** (semanal/mensual) y CSV, escáner de red, modo mantenimiento y arranque automático con Windows.
- **Sincronización con Turso (libSQL)** cada 15 segundos hacia el portal web.

#### `MonitorRTO-Cliente.exe` (PC Cliente LAN / Widget HUD)
- Ejecutable independiente con icono propio y almacenamiento portable en `datos-cliente/monitor_rto_cliente.db`.
- Sondeo distribuido multi-segmento para subredes aisladas (`192.168.5.x`, `10.193.x.x`, `10.196.x.x`) reportando latencia y estado al Monitor.
- **Widget HUD flotante** con semáforo de alto contraste (verde / amarillo / rojo), selector de IP por equipo, orden personalizable, modo ultra-compacto y **plantillas guardadas** aplicables remotamente desde el Monitor.

#### `MonitorRTO-Web` (Portal Web Gerencial)
- Dashboard multi-taladro en **Next.js 15** + **Turso libSQL** + **Microsoft Entra ID SSO** y cuentas locales (`UsersModal`).

#### Despliegue y Documentación
- Script `MonitorRTO-Next/release-exes/Configurar-MonitorRTO.bat` para reglas de Firewall (`TCP 7878`, `UDP 7879`, `ICMPv4`) e instalación del certificado Authenticode `SVC APPs`.
- Diagrama As-Built de referencia: `Diagrama_Taladro_EDV-842_Macolla_F2_2026-12-09.json`.

### Compatibilidad y Notas de Despliegue
- **Base de datos / configuración:** línea base inicial; conservar siempre las carpetas `datos/` y `datos-cliente/` en futuras actualizaciones.
- **Protocolo Mesh:** `TCP 7878` (WebSocket) y `UDP 7879` (Discovery).

---

## Cómo actualizar en campo (sin perder datos)

1. Cerrar `MonitorRTO.exe` o `MonitorRTO-Cliente.exe` desde la bandeja del sistema.
2. **No borrar** ni sobrescribir las carpetas portables:
   - Monitor: `datos/` (`monitor_rto.db`)
   - Cliente: `datos-cliente/` (`monitor_rto_cliente.db`)
3. Reemplazar **únicamente** el archivo `.exe` correspondiente que indique la versión.
4. Ejecutar `Configurar-MonitorRTO.bat` como Administrador **solo si** el changelog indica cambios de puertos/firewall o nuevo certificado de firma.
5. Volver a abrir el ejecutable y verificar que se restablezca la conexión LAN (Mesh) y la sincronización con Turso.

---

## Flujo de Release (Control de Versiones en Remoto)

Cada release se publica en el repositorio remoto (`Sysvencol/Sysvencol-RTO`) siguiendo estos pasos:

1. **Subir versión** en los manifiestos correspondientes (`MonitorRTO-Next/package.json`, `MonitorRTO-Next/src-tauri/Cargo.toml`, `MonitorRTO-Next/src-tauri/tauri.conf.json` y, si aplica, `MonitorRTO-Web/package.json`).
2. **Actualizar `CHANGELOG.md`**: mover cambios de `[Sin publicar]` a `[X.Y.Z] — AAAA-MM-DD`, definir la prioridad de reinstalación por binario y actualizar la tabla de línea base.
3. **Commit, tag y push al remoto:**
   ```bash
   git add -A
   git commit -m "chore(release): vX.Y.Z"
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin main --tags
   ```
4. **Publicar GitHub Release** (`vX.Y.Z`) en `Sysvencol/Sysvencol-RTO`:
   - Pegar las notas de la versión desde este `CHANGELOG.md`.
   - Adjuntar como assets los binarios compilados (`MonitorRTO.exe`, `MonitorRTO-Cliente.exe` y `Configurar-MonitorRTO.bat` si cambió).
   - **Nota:** Los `.exe` no se commitean al historial de Git (están excluidos en `.gitignore`); se versionan como assets de cada GitHub Release.

---

## Plantilla para próximas versiones

```markdown
## [X.Y.Z] — AAAA-MM-DD

### Resumen de reinstalación
- **`MonitorRTO.exe`:** 🔴 Obligatoria / 🟡 Recomendada / 🟢 Opcional / ⚪ No requiere — _Motivo breve_
- **`MonitorRTO-Cliente.exe`:** 🔴 Obligatoria / 🟡 Recomendada / 🟢 Opcional / ⚪ No requiere — _Motivo breve_
- **`MonitorRTO-Web`:** ⚪ No requiere reinstalación en PCs — _Si aplica despliegue web_

### Agregado
- 

### Cambiado
- 

### Corregido
- 

### Compatibilidad y Notas
- **¿Requiere correr `Configurar-MonitorRTO.bat`?** Sí / No
- **¿Compatible con `MonitorRTO` / `MonitorRTO-Cliente` `2.0.0`?** Sí / No (si es No, actualizar ambos juntos)
```
