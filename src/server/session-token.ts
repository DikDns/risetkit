import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "risetkit_session";
const sessionLifetimeSeconds = 7 * 24 * 60 * 60;
const signingKey = () => new TextEncoder().encode(process.env.AUTH_SECRET);

type SessionClaims = {
  userId: string;
  email: string;
  sv: number;
  lastActivity: number;
};

export type SessionToken = SessionClaims & { iat: number; exp: number };

export function createSessionToken(user: Omit<SessionClaims, "lastActivity">): SessionToken {
  const now = Date.now();
  const iat = Math.floor(now / 1000);
  return { ...user, lastActivity: now, iat, exp: iat + sessionLifetimeSeconds };
}

export function signSessionToken({ iat, exp, ...claims }: SessionToken) {
  return new SignJWT(claims).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(iat).setExpirationTime(exp).sign(signingKey());
}

export async function verifySessionToken(cookie: string | undefined): Promise<SessionToken | null> {
  if (!cookie || (process.env.AUTH_SECRET?.length ?? 0) < 32) return null;
  try {
    const { payload } = await jwtVerify(cookie, signingKey(), {
      algorithms: ["HS256"], requiredClaims: ["exp", "iat"], maxTokenAge: sessionLifetimeSeconds,
    });
    const { userId, email, sv, lastActivity, iat, exp } = payload;
    if (typeof userId !== "string" || typeof email !== "string" ||
      typeof sv !== "number" || !Number.isSafeInteger(sv) || sv < 1 ||
      typeof lastActivity !== "number" || !Number.isSafeInteger(lastActivity) ||
      typeof iat !== "number" || typeof exp !== "number" || exp !== iat + sessionLifetimeSeconds ||
      lastActivity < iat * 1000 || lastActivity >= exp * 1000) return null;
    return { userId, email, sv, lastActivity, iat, exp };
  } catch {
    return null;
  }
}

export async function sessionCookie(token: SessionToken | null) {
  const attributes = `HttpOnly; SameSite=Lax; Path=/${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
  if (!token) return `${SESSION_COOKIE}=; Max-Age=0; ${attributes}`;
  return `${SESSION_COOKIE}=${await signSessionToken(token)}; Expires=${new Date(token.exp * 1000).toUTCString()}; ${attributes}`;
}
