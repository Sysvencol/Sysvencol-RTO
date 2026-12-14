import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { normalizeRole, SESSION_COOKIE, signSession, type SessionUser, type UserRole } from "@/lib/auth";
import { ensureWebSchema, getTursoClient } from "@/lib/turso";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errParam = url.searchParams.get("error");

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim()?.replace(/\/$/, "") || url.origin;

  if (errParam || !code) {
    return NextResponse.redirect(`${origin}/login?error=m365_cancelled`);
  }

  const cookieStore = await cookies();
  const savedState = cookieStore.get("m365_oauth_state")?.value;
  if (!savedState || savedState !== state) {
    return NextResponse.redirect(`${origin}/login?error=m365_state_invalid`);
  }

  const tenantId = process.env.AZURE_AD_TENANT_ID?.trim();
  const clientId = process.env.AZURE_AD_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_AD_CLIENT_SECRET?.trim();
  if (!tenantId || !clientId || !clientSecret) {
    return NextResponse.redirect(`${origin}/login?error=m365_not_configured`);
  }

  try {
    const redirectUri = `${origin}/api/auth/microsoft/callback`;
    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          scope: "openid profile email User.Read",
        }),
      }
    );

    if (!tokenRes.ok) {
      return NextResponse.redirect(`${origin}/login?error=m365_token_failed`);
    }

    const tokenJson = await tokenRes.json();
    const accessToken = String(tokenJson.access_token ?? "");

    const meRes = await fetch("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!meRes.ok) {
      return NextResponse.redirect(`${origin}/login?error=m365_profile_failed`);
    }

    const profile = await meRes.json();
    const email = String(profile.mail || profile.userPrincipalName || "")
      .trim()
      .toLowerCase();
    const name = String(profile.displayName || email);

    if (!email) {
      return NextResponse.redirect(`${origin}/login?error=m365_no_email`);
    }

    const adminEmails = (process.env.ADMIN_EMAIL || "admin@sysvencol.com")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    let role: UserRole = adminEmails.includes(email) ? "admin" : "viewer";
    let userId = `m365-${String(profile.id || email)}`;

    const client = getTursoClient();
    if (client) {
      await ensureWebSchema(client);
      const existing = await client.execute({
        sql: "SELECT id, role FROM web_users WHERE LOWER(email) = ?1 LIMIT 1",
        args: [email],
      });
      if (existing.rows[0]) {
        userId = String(existing.rows[0].id);
        role = adminEmails.includes(email) ? "admin" : normalizeRole(String(existing.rows[0].role));
        if (role === "admin" && String(existing.rows[0].role) !== "admin") {
          await client.execute({
            sql: "UPDATE web_users SET role = 'admin' WHERE id = ?1",
            args: [userId],
          });
        }
      } else {
        await client.execute({
          sql: "INSERT INTO web_users (id, email, name, role, password_hash, created_at) VALUES (?1, ?2, ?3, ?4, 'm365-sso', ?5)",
          args: [userId, email, name, role, new Date().toISOString()],
        });
      }
    }

    const sessionUser: SessionUser = { id: userId, email, name, role };
    const sessionToken = signSession(sessionUser);

    const res = NextResponse.redirect(`${origin}/`);
    res.cookies.set("m365_oauth_state", "", { path: "/", maxAge: 0 });
    res.cookies.set(SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch {
    return NextResponse.redirect(`${origin}/login?error=m365_error`);
  }
}
