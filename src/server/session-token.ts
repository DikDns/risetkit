import { SignJWT, jwtVerify, type JWTPayload } from "jose";

export const SESSION_COOKIE = "risetkit_session";

const JWT_ALGORITHM = "HS256";
const MIN_AUTH_SECRET_LENGTH = 32;
const MS_PER_SECOND = 1_000;
const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

type SessionClaims = {
  userId: string;
  email: string;
  sv: number;
  lastActivity: number;
};

export type SessionToken = SessionClaims & { iat: number; exp: number };

const getSigningKey = () => new TextEncoder().encode(process.env.AUTH_SECRET);

function signSessionToken({ iat, exp, ...claims }: SessionToken) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(getSigningKey());
}

function parseSessionToken(payload: JWTPayload): SessionToken | null {
  const { userId, email, sv, lastActivity, iat, exp } = payload;
  const hasValidIdentity = typeof userId === "string" && typeof email === "string";
  const hasValidVersion = typeof sv === "number" && Number.isSafeInteger(sv) && sv >= 1;
  const hasValidTimestamps =
    typeof iat === "number" &&
    typeof exp === "number" &&
    typeof lastActivity === "number" &&
    Number.isSafeInteger(lastActivity) &&
    exp === iat + SESSION_LIFETIME_SECONDS &&
    lastActivity >= iat * MS_PER_SECOND &&
    lastActivity < exp * MS_PER_SECOND;

  if (!hasValidIdentity || !hasValidVersion || !hasValidTimestamps) {
    return null;
  }

  return { userId, email, sv, lastActivity, iat, exp };
}

export function createSessionToken(user: Omit<SessionClaims, "lastActivity">): SessionToken {
  const now = Date.now();
  const iat = Math.floor(now / MS_PER_SECOND);
  return { ...user, lastActivity: now, iat, exp: iat + SESSION_LIFETIME_SECONDS };
}

export async function verifySessionToken(cookie: string | undefined): Promise<SessionToken | null> {
  if (!cookie || (process.env.AUTH_SECRET?.length ?? 0) < MIN_AUTH_SECRET_LENGTH) {
    return null;
  }
  try {
    const { payload } = await jwtVerify(cookie, getSigningKey(), {
      algorithms: [JWT_ALGORITHM],
      requiredClaims: ["exp", "iat"],
      maxTokenAge: SESSION_LIFETIME_SECONDS,
    });
    return parseSessionToken(payload);
  } catch {
    return null;
  }
}

export async function sessionCookie(token: SessionToken | null) {
  const secureFlag = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const attributes = `HttpOnly; SameSite=Lax; Path=/${secureFlag}`;
  if (!token) {
    return `${SESSION_COOKIE}=; Max-Age=0; ${attributes}`;
  }
  const expires = new Date(token.exp * MS_PER_SECOND).toUTCString();
  return `${SESSION_COOKIE}=${await signSessionToken(token)}; Expires=${expires}; ${attributes}`;
}
