import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { ensureWebSchema, getTursoClient, isTursoConfigured } from "@/lib/turso";

export const dynamic = "force-dynamic";

const DEMO_DATA = {
  tursoConfigured: false,
  syncedAt: new Date().toISOString(),
  locations: [
    { id: "loc-petroind", name: "Petroindependencia", description: "Campo petrolero — RTO" },
    { id: "loc-maturin", name: "Maturín", description: "Sede Principal Sysvencol" },
  ],
  rigs: [
    {
      id: "rig-t130",
      locationId: "loc-petroind",
      name: "Taladro T-130",
      rigType: "taladro",
      subnet: "192.168.4.0/24",
      updatedAt: new Date().toISOString(),
    },
    {
      id: "rig-macolla4",
      locationId: "loc-petroind",
      name: "Macolla 4",
      rigType: "taladro",
      subnet: "192.168.5.0/24",
      updatedAt: new Date().toISOString(),
    },
  ],
  devices: [
    {
      id: "dev-l-box4",
      rigId: "rig-t130",
      name: "(L) BOX 4",
      host: "192.168.4.232",
      icon: "Server",
      groupName: "Local RTO (4.x)",
      badge: "LOCAL",
      badgeColor: "cyan",
      state: "online",
      latencyMs: 2.3,
      uptimePct: 99.8,
      confirmedOutage: false,
      updatedAt: new Date().toISOString(),
    },
    {
      id: "dev-l-eperform",
      rigId: "rig-t130",
      name: "(L) E - PERFORM",
      host: "192.168.4.247",
      icon: "Workstation",
      groupName: "Local RTO (4.x)",
      badge: "PUENTE",
      badgeColor: "purple",
      state: "online",
      latencyMs: 1.8,
      uptimePct: 100,
      confirmedOutage: false,
      updatedAt: new Date().toISOString(),
    },
    {
      id: "dev-l-esteering",
      rigId: "rig-t130",
      name: "(L) E - STEERING",
      host: "192.168.4.246",
      icon: "Workstation",
      groupName: "Local RTO (4.x)",
      badge: "",
      badgeColor: "blue",
      state: "online",
      latencyMs: 4.1,
      uptimePct: 99.9,
      confirmedOutage: false,
      updatedAt: new Date().toISOString(),
    },
    {
      id: "dev-slb",
      rigId: "rig-t130",
      name: "SLB",
      host: "192.168.5.99",
      icon: "Workstation",
      groupName: "Terceros / SLB",
      badge: "SLB",
      badgeColor: "amber",
      state: "offline",
      latencyMs: null,
      uptimePct: 84.2,
      confirmedOutage: true,
      updatedAt: new Date().toISOString(),
    },
  ],
  clients: [
    {
      nodeId: "node-eperform",
      rigId: "rig-t130",
      hostname: "E-PERFORM-L",
      ips: "192.168.4.247, 192.168.5.102",
      cpuPct: 24,
      ramPct: 58,
      diskPct: 41,
      hops: 0,
      route: "E-PERFORM-L",
      lastSeenAt: "En vivo",
    },
    {
      nodeId: "node-geosysven",
      rigId: "rig-t130",
      hostname: "GEOSYSVEN",
      ips: "192.168.5.230",
      cpuPct: 31,
      ramPct: 64,
      diskPct: 52,
      hops: 1,
      route: "GEOSYSVEN → E-PERFORM-L",
      lastSeenAt: "En vivo",
    },
  ],
  outages: [],
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const client = getTursoClient();
  if (!client || !isTursoConfigured()) {
    return NextResponse.json(DEMO_DATA);
  }

  try {
    await ensureWebSchema(client);

    const [locRes, rigRes, devRes, cliRes, outRes] = await Promise.all([
      client.execute("SELECT id, name, description FROM locations ORDER BY name ASC"),
      client.execute(
        "SELECT id, location_id, name, rig_type, subnet, updated_at FROM rigs ORDER BY name ASC"
      ),
      client.execute(
        "SELECT id, rig_id, name, host, icon, group_name, badge, badge_color, state, latency_ms, uptime_pct, confirmed_outage, updated_at FROM live_devices ORDER BY name ASC"
      ),
      client.execute(
        "SELECT node_id, rig_id, hostname, ips, cpu_pct, ram_pct, disk_pct, hops, route, last_seen_at FROM client_nodes ORDER BY hostname ASC"
      ),
      client.execute(
        "SELECT id, rig_id, device_name, host, event_id, started_at, ended_at, duration_sec, status, station, notes FROM outages ORDER BY started_at DESC LIMIT 120"
      ),
    ]);

    return NextResponse.json({
      tursoConfigured: true,
      syncedAt: new Date().toISOString(),
      locations: locRes.rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        description: String(r.description ?? ""),
      })),
      rigs: rigRes.rows.map((r) => ({
        id: String(r.id),
        locationId: String(r.location_id),
        name: String(r.name),
        rigType: String(r.rig_type),
        subnet: String(r.subnet),
        updatedAt: String(r.updated_at),
      })),
      devices: devRes.rows.map((r) => ({
        id: String(r.id),
        rigId: String(r.rig_id),
        name: String(r.name),
        host: String(r.host),
        icon: String(r.icon),
        groupName: String(r.group_name),
        badge: String(r.badge ?? ""),
        badgeColor: String(r.badge_color ?? "blue"),
        state: String(r.state),
        latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
        uptimePct: Number(r.uptime_pct ?? 100),
        confirmedOutage: Number(r.confirmed_outage ?? 0) !== 0,
        updatedAt: String(r.updated_at),
      })),
      clients: cliRes.rows.map((r) => ({
        nodeId: String(r.node_id),
        rigId: String(r.rig_id),
        hostname: String(r.hostname),
        ips: String(r.ips),
        cpuPct: Number(r.cpu_pct ?? 0),
        ramPct: Number(r.ram_pct ?? 0),
        diskPct: Number(r.disk_pct ?? 0),
        hops: Number(r.hops ?? 0),
        route: String(r.route ?? ""),
        lastSeenAt: String(r.last_seen_at ?? ""),
      })),
      outages: outRes.rows.map((r) => ({
        id: String(r.id),
        rigId: String(r.rig_id),
        deviceName: String(r.device_name),
        host: String(r.host),
        eventId: String(r.event_id),
        startedAt: String(r.started_at),
        endedAt: r.ended_at ? String(r.ended_at) : null,
        durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
        status: String(r.status),
        station: String(r.station),
        notes: String(r.notes ?? ""),
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Error consultando Turso: ${String(err)}` },
      { status: 500 }
    );
  }
}
