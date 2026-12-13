import crypto from "crypto";
import { cookies } from "next/headers";
import { ensureWebSchema, getTursoClient } from "./turso";

export const SESSION_COOKIE = "sysvencol_rto_session";

export type UserRole = "viewer" | "operator" | "admin";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export function normalizeRole(raw: unknown): UserRole {
  if (raw === "admin") return "admin";
  if (raw === "operator") return "operator";
  return "viewer";
}

export function hasRole(user: SessionUser | null, allowed: UserRole[]): boolean {
  if (!user) return false;
  return allowed.includes(user.role);
}

function getSecret(): string {
  return process.env.AUTH_SECRET?.trim() || "sysvencol-rto-dev-secret-change-me";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signSession(user: SessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({ ...user, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof parsed.exp === "number" && Date.now() > parsed.exp) return null;
    return {
      id: parsed.id,
      email: parsed.email,
      name: parsed.name,
      role: normalizeRole(parsed.role),
    };
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export async function ensureInitialAdmin(): Promise<void> {
  const client = getTursoClient();
  if (!client) return;
  await ensureWebSchema(client);

  const countRes = await client.execute("SELECT COUNT(*) as c FROM web_users");
  const count = Number(countRes.rows[0]?.c ?? 0);
  if (count > 0) return;

  const email = (process.env.ADMIN_EMAIL?.trim() || "admin@sysvencol.com").toLowerCase();
  const password = process.env.ADMIN_PASSWORD?.trim() || "SysvencolRTO2026!";
  const name = process.env.ADMIN_NAME?.trim() || "Administrador RTO";

  await client.execute({
    sql: "INSERT OR IGNORE INTO web_users (id, email, name, role, password_hash, created_at) VALUES (?1, ?2, ?3, 'admin', ?4, ?5)",
    args: ["usr-admin", email, name, hashPassword(password), new Date().toISOString()],
  });
}

export async function authenticateUser(
  emailRaw: string,
  password: string
): Promise<SessionUser | null> {
  const email = emailRaw.trim().toLowerCase();
  const client = getTursoClient();

  if (!client) {
    // Local preview fallback when Turso env vars are not configured yet
    const fallbackEmail = (process.env.ADMIN_EMAIL?.trim() || "admin@sysvencol.com").toLowerCase();
    const fallbackPass = process.env.ADMIN_PASSWORD?.trim() || "SysvencolRTO2026!";
    if (email === fallbackEmail && password === fallbackPass) {
      return {
        id: "usr-demo-admin",
        email: fallbackEmail,
        name: process.env.ADMIN_NAME?.trim() || "Administrador RTO (Demo)",
        role: "admin",
      };
    }
    return null;
  }

  await ensureInitialAdmin();
  const res = await client.execute({
    sql: "SELECT id, email, name, role, password_hash FROM web_users WHERE LOWER(email) = ?1 LIMIT 1",
    args: [email],
  });
  const row = res.rows[0];
  if (!row) return null;

  const storedHash = String(row.password_hash ?? "");
  if (!verifyPassword(password, storedHash)) return null;

  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: normalizeRole(String(row.role)),
  };
}
