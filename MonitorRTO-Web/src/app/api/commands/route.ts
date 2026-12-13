import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, type UserRole } from "@/lib/auth";
import { ensureWebSchema, getTursoClient, isTursoConfigured } from "@/lib/turso";

export const dynamic = "force-dynamic";

const ACTION_PERMISSIONS: Record<string, UserRole[]> = {
  // Operator + Admin actions
  set_alarm_muted: ["operator", "admin"],
  set_maintenance: ["operator", "admin"],
  force_sync: ["operator", "admin"],
  client_widget_command: ["operator", "admin"],
  update_client_profile: ["operator", "admin"],
  forget_client: ["operator", "admin"],
  // Admin-only actions
  upsert_location: ["admin"],
  delete_location: ["admin"],
  upsert_rig: ["admin"],
  delete_rig: ["admin"],
  upsert_device: ["admin"],
  delete_device: ["admin"],
  update_alert_settings: ["admin"],
};

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const client = getTursoClient();
  if (!client || !isTursoConfigured()) {
    return NextResponse.json({ commands: [] });
  }

  try {
    await ensureWebSchema(client);
    const { searchParams } = new URL(req.url);
    const rigId = searchParams.get("rigId");

    const res = rigId && rigId !== "ALL"
      ? await client.execute({
          sql: "SELECT id, rig_id, action, payload_json, status, requested_by, requested_at, executed_at, result_msg FROM remote_commands WHERE rig_id = ?1 OR rig_id = '*' ORDER BY requested_at DESC LIMIT 100",
          args: [rigId],
        })
      : await client.execute(
          "SELECT id, rig_id, action, payload_json, status, requested_by, requested_at, executed_at, result_msg FROM remote_commands ORDER BY requested_at DESC LIMIT 100"
        );

    return NextResponse.json({
      commands: res.rows.map((r) => ({
        id: String(r.id),
        rigId: String(r.rig_id),
        action: String(r.action),
        payloadJson: String(r.payload_json ?? "{}"),
        status: String(r.status),
        requestedBy: String(r.requested_by),
        requestedAt: String(r.requested_at),
        executedAt: r.executed_at ? String(r.executed_at) : null,
        resultMsg: r.result_msg ? String(r.result_msg) : null,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Error consultando comandos: ${String(err)}` },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const client = getTursoClient();
  if (!client || !isTursoConfigured()) {
    return NextResponse.json(
      { error: "Turso no está configurado en el servidor web." },
      { status: 400 }
    );
  }

  let body: { rigId?: string; action?: string; payload?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const action = String(body.action ?? "").trim();
  const rigId = String(body.rigId ?? "*").trim() || "*";
  const payload = body.payload && typeof body.payload === "object" ? body.payload : {};

  const allowed = ACTION_PERMISSIONS[action];
  if (!allowed) {
    return NextResponse.json({ error: `Acción no soportada: ${action}` }, { status: 400 });
  }
  if (!hasRole(user, allowed)) {
    return NextResponse.json(
      { error: `Permiso denegado: tu rol (${user.role}) no puede ejecutar '${action}'.` },
      { status: 403 }
    );
  }

  try {
    await ensureWebSchema(client);
    const id = `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    await client.execute({
      sql: "INSERT INTO remote_commands (id, rig_id, action, payload_json, status, requested_by, requested_at) VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6)",
      args: [
        id,
        rigId,
        action,
        JSON.stringify(payload),
        `${user.name} <${user.email}>`,
        nowIso,
      ],
    });

    // Immediate cloud tombstones for delete actions so the Web reflects changes immediately
    // and no Monitor revives the deleted entity before polling completes
    if (action === "delete_location" && typeof payload.id === "string") {
      await client.batch([
        {
          sql: "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at) VALUES ('location', ?1, ?2) ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
          args: [payload.id, nowIso],
        },
        {
          sql: "DELETE FROM live_devices WHERE rig_id IN (SELECT id FROM rigs WHERE location_id = ?1)",
          args: [payload.id],
        },
        { sql: "DELETE FROM rigs WHERE location_id = ?1", args: [payload.id] },
        { sql: "DELETE FROM locations WHERE id = ?1", args: [payload.id] },
      ]);
    } else if (action === "delete_rig" && typeof payload.id === "string") {
      await client.batch([
        {
          sql: "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at) VALUES ('rig', ?1, ?2) ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
          args: [payload.id, nowIso],
        },
        { sql: "DELETE FROM live_devices WHERE rig_id = ?1", args: [payload.id] },
        { sql: "DELETE FROM client_nodes WHERE rig_id = ?1", args: [payload.id] },
        { sql: "DELETE FROM rig_diagrams WHERE rig_id = ?1", args: [payload.id] },
        { sql: "DELETE FROM monitor_nodes WHERE rig_id = ?1", args: [payload.id] },
        { sql: "DELETE FROM rigs WHERE id = ?1", args: [payload.id] },
      ]);
    } else if (action === "delete_device" && typeof payload.id === "string") {
      await client.batch([
        {
          sql: "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at) VALUES ('device', ?1, ?2) ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
          args: [payload.id, nowIso],
        },
        { sql: "DELETE FROM live_devices WHERE id = ?1", args: [payload.id] },
      ]);
    } else if (action === "forget_client" && typeof payload.nodeId === "string") {
      await client.batch([
        {
          sql: "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at) VALUES ('client_node', ?1, ?2) ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
          args: [payload.nodeId, nowIso],
        },
        { sql: "DELETE FROM client_nodes WHERE node_id = ?1", args: [payload.nodeId] },
      ]);
    }

    return NextResponse.json({
      ok: true,
      id,
      status: "pending",
      message: "Comando encolado. El Monitor lo ejecutará en unos segundos.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Error encolando comando: ${String(err)}` },
      { status: 500 }
    );
  }
}
