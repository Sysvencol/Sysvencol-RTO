# Monitor RTO Web — Portal Gerencial en la Nube

Portal web en tiempo real de **Sysvencol, C.A.** (`https://rto.sysvencol.com`) construido con **Next.js 15 (App Router)**, **React 19**, **Tailwind CSS v4** y **Turso (`@libsql/client`)**.

Permite a gerencia e ingeniería supervisar desde cualquier navegador o teléfono el estado en vivo de todos los taladros, sedes, equipos y caídas sincronizados por `MonitorRTO.exe`.

---

## Características

- **Dashboard en Tiempo Real (`DashboardClient.tsx`):** KPIs globales de disponibilidad (SLA), equipos en línea/degradados/caídos, filtros por ubicación/taladro y estado de PCs cliente conectadas.
- **Sincronización Directa con Turso (`src/lib/turso.ts`):** lectura directa desde la misma base de datos libSQL que actualiza `MonitorRTO.exe` cada 15 segundos (con modo demo automático si Turso no está configurado).
- **Autenticación Dual (`src/lib/auth.ts`):**
  - **Microsoft Entra ID (SSO):** flujo OAuth 2.0 en `/api/auth/microsoft` y `/api/auth/microsoft/callback`.
  - **Autenticación Local:** login por correo/contraseña (`/api/auth/login`, `/api/auth/logout`, `/api/auth/me`) con cookies firmadas y gestión de usuarios (`/api/users`, `UsersModal.tsx`).

---

## Estructura

```text
MonitorRTO-Web/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/
│   │   │   │   ├── login/route.ts
│   │   │   │   ├── logout/route.ts
│   │   │   │   ├── me/route.ts
│   │   │   │   └── microsoft/
│   │   │   │       ├── route.ts
│   │   │   │       └── callback/route.ts
│   │   │   ├── overview/route.ts       # Snapshot consolidado desde Turso
│   │   │   └── users/route.ts          # CRUD de usuarios del portal
│   │   ├── login/page.tsx              # Pantalla de inicio de sesión
│   │   ├── layout.tsx
│   │   └── page.tsx                    # Dashboard principal protegido
│   ├── components/
│   │   ├── DashboardClient.tsx
│   │   └── UsersModal.tsx
│   └── lib/
│       ├── auth.ts                     # Sesiones y verificación de credenciales
│       └── turso.ts                    # Cliente @libsql/client y esquema web
├── .env.example
├── next.config.ts
└── package.json
```

---

## Variables de Entorno

Copia [`.env.example`](./.env.example) a `.env.local` (en desarrollo) o configúralas en **Vercel → Project Settings → Environment Variables**:

| Variable | Descripción |
|---|---|
| `TURSO_DATABASE_URL` | URL de la base de datos Turso (`libsql://...`) |
| `TURSO_AUTH_TOKEN` | Token de autenticación de Turso |
| `AUTH_SECRET` | Secreto aleatorio largo para firmar las cookies de sesión |
| `ADMIN_EMAIL` | Correo del usuario administrador inicial |
| `ADMIN_PASSWORD` | Contraseña inicial del administrador |
| `ADMIN_NAME` | Nombre visible del administrador |
| `MICROSOFT_CLIENT_ID` | *(Opcional)* Application (client) ID de Microsoft Entra ID para SSO |
| `MICROSOFT_CLIENT_SECRET` | *(Opcional)* Client Secret de Entra ID |
| `MICROSOFT_TENANT_ID` | *(Opcional)* Directory (tenant) ID de GoldStar / Sysvencol |

---

## Comandos

```powershell
# 1. Instalar dependencias
pnpm install

# 2. Ejecutar servidor local en http://localhost:3000
pnpm dev

# 3. Compilar para producción
pnpm build

# 4. Iniciar build de producción
pnpm start
```
