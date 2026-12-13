import { createClient, type Client } from "@libsql/client";

let cachedClient: Client | null = null;
let schemaInitialized = false;

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL?.trim());
}

export function getTursoClient(): Client | null {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) return null;

  if (!cachedClient) {
    cachedClient = createClient({
      url,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
    });
  }
  return cachedClient;
}

export async function ensureWebSchema(client: Client): Promise<void> {
  if (schemaInitialized) return;
  await client.batch([
    `CREATE TABLE IF NOT EXISTS locations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE TABLE IF NOT EXISTS rigs (
      id TEXT PRIMARY KEY,
      location_id TEXT NOT NULL,
      name TEXT NOT NULL,
      rig_type TEXT NOT NULL,
      subnet TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS live_devices (
      id TEXT PRIMARY KEY,
      rig_id TEXT NOT NULL,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      icon TEXT NOT NULL,
      group_name TEXT NOT NULL,
      badge TEXT NOT NULL,
      badge_color TEXT NOT NULL,
      state TEXT NOT NULL,
      latency_ms REAL,
      uptime_pct REAL NOT NULL,
      confirmed_outage INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      maintenance_until TEXT,
      maintenance_reason TEXT NOT NULL DEFAULT '',
      extra_hosts TEXT NOT NULL DEFAULT '[]',
      probe_kind TEXT NOT NULL DEFAULT 'auto',
      probe_port INTEGER
    )`,
    `CREATE TABLE IF NOT EXISTS client_nodes (
      node_id TEXT PRIMARY KEY,
      rig_id TEXT NOT NULL,
      hostname TEXT NOT NULL,
      ips TEXT NOT NULL,
      cpu_pct REAL NOT NULL,
      ram_pct REAL NOT NULL,
      disk_pct REAL NOT NULL,
      hops INTEGER NOT NULL,
      route TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'online',
      is_relay INTEGER NOT NULL DEFAULT 0,
      widget_open INTEGER NOT NULL DEFAULT 1,
      widget_locked INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS outages (
      id TEXT PRIMARY KEY,
      rig_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      host TEXT NOT NULL,
      event_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_sec INTEGER,
      status TEXT NOT NULL,
      station TEXT NOT NULL,
      notes TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS web_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS deleted_entities (
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, entity_id)
    )`,
    `CREATE TABLE IF NOT EXISTS monitor_nodes (
      rig_id TEXT PRIMARY KEY,
      node_id TEXT NOT NULL,
      hostname TEXT NOT NULL,
      app_version TEXT NOT NULL,
      alarm_muted INTEGER NOT NULL DEFAULT 0,
      online_count INTEGER NOT NULL DEFAULT 0,
      offline_count INTEGER NOT NULL DEFAULT 0,
      last_sync_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS rig_diagrams (
      rig_id TEXT PRIMARY KEY,
      diagram_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS remote_commands (
      id TEXT PRIMARY KEY,
      rig_id TEXT NOT NULL,
      action TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      requested_by TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      executed_at TEXT,
      result_msg TEXT
    )`,
  ]);

  // Safe column migrations for existing Turso databases
  const alters = [
    "ALTER TABLE live_devices ADD COLUMN maintenance_until TEXT",
    "ALTER TABLE live_devices ADD COLUMN maintenance_reason TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE live_devices ADD COLUMN extra_hosts TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE live_devices ADD COLUMN probe_kind TEXT NOT NULL DEFAULT 'auto'",
    "ALTER TABLE live_devices ADD COLUMN probe_port INTEGER",
    "ALTER TABLE client_nodes ADD COLUMN status TEXT NOT NULL DEFAULT 'online'",
    "ALTER TABLE client_nodes ADD COLUMN is_relay INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE client_nodes ADD COLUMN widget_open INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE client_nodes ADD COLUMN widget_locked INTEGER NOT NULL DEFAULT 0",
  ];
  for (const sql of alters) {
    try {
      await client.execute(sql);
    } catch {
      // Column already exists
    }
  }

  schemaInitialized = true;
}
