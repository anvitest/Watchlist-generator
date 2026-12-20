import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "./types.ts";

export function expectedAudience(
  pathname: string,
  env: Env,
): string | null {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return env.AUD_TAG_FOR_ADMIN;
  }

  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    return env.AUD_TAG_FOR_API;
  }

  return null;
}

export async function isAdmin(
  request: Request,
  env: Env,
  pathname: string,
): Promise<boolean> {
  if (
    env.LOCAL_ADMIN_BYPASS === "true" &&
    new URL(request.url).hostname === "localhost"
  ) {
    return true;
  }

  const audience = expectedAudience(pathname, env);
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (
    !audience ||
    !token ||
    !env.ACCESS_TEAM_DOMAIN ||
    !env.ADMIN_EMAILS
  ) {
    return false;
  }

  try {
    const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "");
    const jwks = createRemoteJWKSet(
      new URL(`${issuer}/cdn-cgi/access/certs`),
    );
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience,
    });

    const email = String(payload.email ?? "").toLowerCase();
    return env.ADMIN_EMAILS
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .includes(email);
  } catch {
    return false;
  }
}
