# Sysvencol RTO — Plataforma de Monitoreo de Red en Tiempo Real

Monorepositorio oficial de **Monitor RTO** de **Sysvencol, C.A.** (Maturín, Venezuela), diseñado para la supervisión continua 24/7 de taladros, macollas, oficinas y enlaces críticos de Real-Time Operations (RTO).

Integra dos aplicaciones sincronizadas en tiempo real mediante **Turso (libSQL)**:

1. **[`MonitorRTO-Next/`](./MonitorRTO-Next/README.md)** — Aplicación de escritorio Windows 100% portable construida en **Tauri v2 (Rust + WebView2)** + **React 19 + TypeScript + Tailwind CSS v4**, con dos ejecutables firmados:
   - **`MonitorRTO.exe`** (PC Monitor Central — icono Radar RTO)
   - **`MonitorRTO-Cliente.exe`** (PC Cliente LAN / Widget HUD — icono Monitor Cliente)
2. **[`MonitorRTO-Web/`](./MonitorRTO-Web/README.md)** — Portal web gerencial en **Next.js 15 (App Router)** + **React 19** + **Tailwind CSS v4** desplegado en Vercel (`https://rto.sysvencol.com`), con autenticación local y **Microsoft Entra ID SSO**.

---

## Arquitectura General

```mermaid
flowchart LR
    subgraph Campo["Red Local del Taladro / Macolla"]
        M["MonitorRTO.exe<br/>PC Monitor (Rust + SQLite WAL)"]
        C1["MonitorRTO-Cliente.exe<br/>PC Puente Multi-Segmento"]
        C2["MonitorRTO-Cliente.exe<br/>PC Operador (Widget HUD)"]
        MK["MikroTik RouterOS<br/>(REST / API)"]
        EQ["Equipos Críticos Multi-IP<br/>(ICMP / TCP / HTTP / HTTPS / SSH)"]

        M <-->|"LAN Tela de Araña<br/>WS :7878 · UDP :7879"| C1
        C1 <-->|"Relay Multi-Segmento"| C2
        M <-->|"Sondeo Nativo"| EQ
        C1 <-->|"Sondeo Distribuido<br/>(192.168.5.x / 10.x)"| EQ
        M <-->|"Telemetría & Control"| MK
    end

    subgraph Nube["Nube & Alertas"]
        T[("Turso libSQL<br/>(Sincronización c/15s)")]
        R["Resend API<br/>(Resumen Diario HTML)"]
        TG["Telegram Bot / Webhooks<br/>(Alertas Inmediatas)"]
        W["MonitorRTO-Web<br/>(Next.js 15 · Vercel)"]
    end

    M -->|"Sync HTTP Pipeline"| T
    M -->|"Alertas"| R
    M -->|"Alertas"| TG
    T <-->|"Lectura en Vivo"| W
```

---

## Estructura del Repositorio

```text
Sysvencol-RTO/
├── MonitorRTO-Next/              # App de Escritorio (Tauri v2 + Rust + React)
│   ├── src/                      # Frontend React + TypeScript + Tailwind v4
│   │   ├── assets/brand/         # Logos oficiales (logo-monitor-rto.png, logo-monitor-rto-cliente.png)
│   │   ├── assets/equip/         # Ilustraciones de equipos de red
│   │   ├── components/           # Dashboard, Diagrama, Widget HUD, MikroTik, Reportes, Modales
│   │   └── utils/                # Utilidades de badges, PDF y formato
│   ├── src-tauri/                # Backend Rust (ICMP nativo, TCP/HTTP, SQLite WAL, Mesh, Turso, Resend)
│   │   ├── src/bin/              # Entrypoint dedicado para MonitorRTO-Cliente.exe
│   │   └── icons/                # Iconos multiresolución (.ico y .png) para Monitor y Cliente
│   ├── release-exes/             # Script Configurar-MonitorRTO.bat (los .exe y datos/ se ignoran en git)
│   ├── design-figma-v3/          # Referencias de diseño y respaldo JSON del diagrama EDV-842
│   └── README.md                 # Documentación técnica detallada de la app de escritorio
├── MonitorRTO-Web/               # Portal Web Gerencial (Next.js 15 + Turso + Entra ID)
│   ├── src/app/                  # Páginas y Route Handlers (/api/auth/*, /api/overview, /api/users)
│   ├── src/components/           # DashboardClient, UsersModal
│   ├── src/lib/                  # Cliente Turso y librería de autenticación
│   └── README.md                 # Documentación técnica detallada del portal web
├── Diagrama_Taladro_EDV-842_Macolla_F2_2026-12-09.json  # Diagrama As-Built exportable
└── README.md                     # Este documento
```

---

## Capacidades Principales

### App de Escritorio (`MonitorRTO-Next`)
- **100% Portable:** lee y guarda su base de datos SQLite en `datos/monitor_rto.db` (Monitor) o `datos-cliente/` (Cliente) junto al `.exe`, sin depender del registro ni de configuraciones por PC.
- **Motor Multi-Protocolo y Multi-IP en Rust:** sondeo concurrente con `tokio` mediante **ICMP nativo de Windows (`IcmpSendEcho`)**, **TCP**, **HTTP/HTTPS** y **SSH**, soportando múltiples IPs por equipo (`extra_hosts`) con evaluación paralela.
- **Red LAN "Tela de Araña" (Multi-Segmento):** `MonitorRTO-Cliente.exe` en PCs con múltiples tarjetas de red actúa como puente, sondea subredes aisladas (`192.168.5.x`, `10.193.x.x`, `10.196.x.x`) y reporta latencia/estado en tiempo real al Monitor.
- **Widget HUD Flotante y Plantillas Guardadas:** semáforo de alto contraste (Verde en línea / Amarillo latencia alta / Rojo caído), orden personalizable de equipos, selector de IP por equipo (`Primaria`, `Activa`, `Todas` o IP puntual), modo ultra-compacto sin recortes y plantillas reutilizables aplicables a cualquier PC Cliente.
- **Diagrama de Red Interactivo (estilo Excalidraw):** zoom/paneo con trackpad, selección múltiple por recuadro (`V`), edición directa de rutas ortogonales de cables con puntos de quiebre, deshacer (`Ctrl+Z`), pantalla completa, y **Exportar / Importar JSON** + **PNG**.
- **Control MikroTik:** consulta de interfaces, DHCP leases, tráfico y diagnóstico directo del router de campo.
- **Jerarquía Editable:** gestión y edición en línea de **Ubicaciones / Campos** y **Taladros / Sedes**.
- **Alertas y Reportes:** alertas instantáneas por **Telegram** y webhooks, resumen diario HTML por correo con **Resend**, exportación de **Reportes PDF** (semanal/mensual) y CSV, escáner de red, modo mantenimiento y arranque automático con Windows.

### Portal Web (`MonitorRTO-Web`)
- **Vista Consolidada Multi-Taladro:** consulta en tiempo real el estado de todas las ubicaciones, taladros, equipos y caídas sincronizadas en **Turso libSQL**.
- **Autenticación Dual:** inicio de sesión corporativo con **Microsoft Entra ID (OAuth 2.0)** y cuentas locales con gestión de usuarios integrada (`UsersModal`).
- **Despliegue Cloud-Native:** optimizado para **Vercel** (`Next.js 15` + `@libsql/client`).

---

## Despliegue Rápido en Campo (Windows)

Para desplegar la app de escritorio en un taladro solo se necesitan **3 archivos** en una carpeta (más la carpeta portable `datos/`):

1. `MonitorRTO.exe` (en la PC Monitor)
2. `MonitorRTO-Cliente.exe` (en cada PC Operador / Puente)
3. `Configurar-MonitorRTO.bat` (ejecutar **1 vez como Administrador** en cada PC para abrir puertos `TCP 7878`, `UDP 7879`, `ICMPv4` e instalar el certificado de firma `SVC APPs`).

---

## Seguridad y Manejo de Secretos

- **Nunca** se guardan tokens reales de Turso, claves de Resend, bots de Telegram ni bases de datos SQLite en Git.
- Los archivos `.env`, `.env.local`, `*.db`, `*.exe` y `release-exes/datos/` están excluidos en [`.gitignore`](./.gitignore).
- Usa `.env.example` en cada subproyecto como referencia de variables.

---

**Desarrollado por:** Ing. Andrés Ortiz — **SVC APPs · Sysvencol, C.A.** (Maturín, Venezuela)
