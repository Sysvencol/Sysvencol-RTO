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
      updated_at TEXT NOT NULL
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
      last_seen_at TEXT NOT NULL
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
  ]);
  schemaInitialized = true;
}
