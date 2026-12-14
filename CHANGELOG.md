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
| **`MonitorRTO.exe`** | `2.1.0` | 2026-12-13 | Pendiente recompilar y actualizar en PC Monitor |
| **`MonitorRTO-Cliente.exe`** | `2.1.0` | 2026-12-13 | Pendiente recompilar y actualizar en PCs Cliente |
| **`Configurar-MonitorRTO.bat`** | `2.0.0` | 2026-12-13 | **No requiere volver a ejecutar** si ya se corrió en `2.0.0` |
| **`MonitorRTO-Web`** | `2.1.0` | 2026-12-13 | Listo para desplegar en Vercel (`rto.sysvencol.com`) |

> **Nota de versionado:** Las versiones siguen los manifiestos técnicos (`package.json`, `Cargo.toml` y `tauri.conf.json`), partiendo de `2.0.0` como línea base inicial en campo.

---

## [Sin publicar]

### Impacto previsto para reinstalación
- **`MonitorRTO.exe`:** ⚪ **No requiere** — Cambios exclusivos del portal web.
- **`MonitorRTO-Cliente.exe`:** ⚪ **No requiere** — Cambios exclusivos del portal web.
- **`Configurar-MonitorRTO.bat` (Configurador):** ⚪ **No requiere**.
- **`MonitorRTO-Web`:** 🟢 **Desplegado automáticamente en Vercel** (`rto.sysvencol.com`).

### Agregado
- **Rediseño Web v3 (NOC Command Center)** basado en el archivo Figma `Sysvencol Monitor RTO — Rediseño Web v3`:
  - Nueva **Sidebar NOC oscura (`#0B1120`)** responsive (fija en escritorio + drawer móvil) con selector jerárquico de Ubicación/Taladro, navegación con contadores en vivo, estado del Monitor (`Online/Offline`, `Silenciar`, `Sync`) y perfil de usuario.
  - **KPI Strip** de 4 tarjetas operacionales (Equipos en Línea, Caídas Activas, Latencia Promedio y Clientes LAN Mesh).
  - Tarjetas de **Clientes LAN** con barras de progreso de `CPU / RAM / Disco` y controles remotos de Widget.
  - **Modal unificado `ConfirmDeleteModal`** anti-missclick en todas las eliminaciones (Ubicaciones, Taladros, Equipos, Clientes LAN y Usuarios).
  - **Diagrama de Red en Vivo** alineado visualmente con `MonitorRTO.exe` (nodos `PC MONITOR`, tráilers con alerta `FALLO`, cables ortogonales con etiquetas, modo Claro/Oscuro, auto-encuadre y pantalla completa).

### Cambiado
- _Sin cambios aún._

### Corregido
- Detección de estado `Online/Offline` para clientes legacy `v2.0.0` (`HH:MM:SS`) y promoción automática de `ADMIN_EMAIL` en inicio de sesión Microsoft Entra ID.

---

## [2.1.0] — 2026-12-13

### Resumen de reinstalación
- **`MonitorRTO.exe`:** 🟡 **Recomendada** — Corrige borrado en la nube (tombstones), muestra clientes conocidos/offline sin desapariciones, sube estado del Monitor + diagrama y habilita control remoto desde la web.
- **`MonitorRTO-Cliente.exe`:** 🟡 **Recomendada** — Genera `node_id` único persistente (evita colisiones en PCs con mismo hostname) y mantiene compatibilidad con perfiles existentes.
- **`Configurar-MonitorRTO.bat` (Configurador):** ⚪ **No requiere ejecutar** — Mismos puertos de Firewall (`TCP 7878`, `UDP 7879`, `ICMPv4`) y mismo certificado de firma `SVC APPs` (solo ejecutar si es una PC nueva).
- **`MonitorRTO-Web`:** ⚪ **No requiere reinstalación en PCs** — Desplegar en Vercel para activar roles (`viewer`/`operator`/`admin`), control remoto, diagrama, auditoría y exportación CSV/PDF.

### Agregado
- **Borrado sincronizado con tombstones (`deleted_entities`)** entre SQLite local y Turso: eliminar una ubicación, taladro, equipo o cliente en un Monitor (o desde la web) propaga el borrado sin que otros Monitores lo vuelvan a subir.
- **Clientes conocidos persistidos (`known_clients`)** en el Monitor: muestra clientes **Online** arriba y **Offline · última vez visto** debajo, con botón **Quitar** sincronizado con Turso.
- **Control remoto bidireccional Web → Monitor (`remote_commands`)** con polling cada 6 segundos en `MonitorRTO.exe`:
  - `operator` / `admin`: silenciar/activar alarma, modo mantenimiento por equipo, forzar sync, control remoto de widget de clientes (mostrar/ocultar, fijar/desbloquear, perfil) y quitar clientes offline.
  - `admin`: CRUD completo de ubicaciones, taladros y equipos, además de configuración remota de alertas (Telegram / Resend correo).
- **Roles ampliados en `MonitorRTO-Web`**: `viewer`, `operator` y `admin`.
- **Nuevas opciones en `MonitorRTO-Web`**:
  - Búsqueda, filtros por estado/grupo y alternancia de vista **Tarjetas / Tabla compacta**.
  - Exportación de reportes **CSV** (equipos y caídas) y **PDF** gerencial.
  - Pestaña **Diagrama** (solo lectura sincronizada desde `MonitorRTO.exe` con estado de equipos en vivo y zoom).
  - Pestaña **Auditoría** con historial de comandos remotos y estado Online/Offline del Monitor (`monitor_nodes`).
  - Alertas opcionales en el navegador (sonido + notificación Web + badge en título de pestaña).

### Corregido
- **Clientes LAN que salían en la web pero no en el Monitor (#1):** corregida la colisión de `node_id` por hostname repetido, ampliado timeout activo a 35s y persistidos clientes conocidos para distinguir `Online` vs `Offline`.
- **Ubicaciones/equipos borrados en el Monitor que permanecían en la nube (#4):** agregada reconciliación por `rig_id` y propagación bidireccional de tombstones en Turso.

### Compatibilidad y Notas
- **¿Requiere correr `Configurar-MonitorRTO.bat`?** No (mismos puertos `TCP 7878` y `UDP 7879`).
- **¿Compatible con `MonitorRTO` / `MonitorRTO-Cliente` `2.0.0`?** Sí; los clientes `2.0.0` siguen conectándose al Monitor `2.1.0`, aunque conviene actualizarlos para obtener `node_id` único y marca de tiempo ISO.

---

## [2.0.0] — 2026-12-13 (Línea Base Inicial en Campo)

### Resumen de reinstalación
- **`MonitorRTO.exe`:** 🟢 **Base instalada** — No requiere reinstalar si ya tienes esta compilación (`4d65472`).
- **`MonitorRTO-Cliente.exe`:** 🟢 **Base instalada** — No requiere reinstalar si ya tienes esta compilación (`4d65472`).
- **`Configurar-MonitorRTO.bat` (Configurador):** 🔴 **Obligatoria (1 vez por PC nueva)** — Abre puertos `TCP 7878`, `UDP 7879`, `ICMPv4` e instala el certificado `SVC APPs`.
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
- **`Configurar-MonitorRTO.bat` (Configurador):** 🔴 Sí (ejecutar como Admin) / ⚪ No requiere — _Motivo (puertos/certificado)_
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
