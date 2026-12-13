import crypto from "crypto";
import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const tenantId = process.env.AZURE_AD_TENANT_ID?.trim();
  const clientId = process.env.AZURE_AD_CLIENT_ID?.trim();

  if (!tenantId || !clientId) {
    return NextResponse.redirect(new URL("/login?error=m365_not_configured", req.url));
  }

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim()?.replace(/\/$/, "") ||
    new URL(req.url).origin;
  const redirectUri = `${origin}/api/auth/microsoft/callback`;
  const state = crypto.randomBytes(24).toString("base64url");

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: "openid profile email User.Read",
    state,
    prompt: "select_account",
  });

  const authUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?${params.toString()}`;
  const res = NextResponse.redirect(authUrl);
  res.cookies.set("m365_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
