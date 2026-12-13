import { NextResponse } from "next/server";
import { getCurrentUser, hashPassword } from "@/lib/auth";
import { ensureWebSchema, getTursoClient } from "@/lib/turso";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Solo administradores" }, { status: 403 });
  }

  const client = getTursoClient();
  if (!client) {
    return NextResponse.json({ users: [] });
  }

  await ensureWebSchema(client);
  const res = await client.execute(
    "SELECT id, email, name, role, created_at FROM web_users ORDER BY created_at DESC"
  );
  return NextResponse.json({
    users: res.rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role),
      createdAt: String(r.created_at),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Solo administradores" }, { status: 403 });
  }

  const client = getTursoClient();
  if (!client) {
    return NextResponse.json(
      { error: "Configura TURSO_DATABASE_URL para gestionar usuarios." },
      { status: 400 }
    );
  }

  const body = await req.json();
  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  const password = String(body.password ?? "");
  const role = body.role === "admin" ? "admin" : "viewer";

  if (!email || !name || password.length < 6) {
    return NextResponse.json(
      { error: "Completa nombre, correo y contraseña (mínimo 6 caracteres)." },
      { status: 400 }
    );
  }

  await ensureWebSchema(client);
  const id = `usr-${Date.now().toString(36)}`;
  try {
    await client.execute({
      sql: "INSERT INTO web_users (id, email, name, role, password_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      args: [id, email, name, role, hashPassword(password), new Date().toISOString()],
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: `No se pudo crear el usuario (¿correo duplicado?): ${String(err)}` },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Solo administradores" }, { status: 403 });
  }
  const client = getTursoClient();
  if (!client) return NextResponse.json({ ok: true });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id || id === user.id) {
    return NextResponse.json(
      { error: "No puedes eliminar tu propio usuario activo." },
      { status: 400 }
    );
  }

  await client.execute({ sql: "DELETE FROM web_users WHERE id = ?1", args: [id] });
  return NextResponse.json({ ok: true });
}
