import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/env";

const decodeKey = (key: string) => Buffer.from(key, key.length === 64 ? "hex" : "base64");
const currentKey = decodeKey(env.DATA_ENCRYPTION_KEY);
const previousKey = env.DATA_ENCRYPTION_KEY_PREV && decodeKey(env.DATA_ENCRYPTION_KEY_PREV);
const algorithm = "aes-256-gcm";
const tagLength = 16;

export function encryptString(value: string, aad: string): string;
export function encryptString(value: null, aad: string): null;
export function encryptString(value: string | null, aad: string): string | null;
export function encryptString(value: string | null, aad: string) {
  if (value === null) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, currentKey, iv, { authTagLength: tagLength });
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(":");
}

function decodePart(part: string) {
  const decoded = Buffer.from(part, "base64url");
  if (decoded.toString("base64url") !== part) throw new Error("Invalid encrypted value");
  return decoded;
}

function decrypt(value: string, aad: string) {
  const parts = value.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Invalid encrypted value");
  const [iv, tag, ciphertext] = parts.slice(1).map(decodePart);
  if (iv.length !== 12 || tag.length !== tagLength) throw new Error("Invalid encrypted value");

  const open = (key: Buffer) => {
    const decipher = createDecipheriv(algorithm, key, iv, { authTagLength: tagLength });
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  };

  try {
    return { plaintext: open(currentKey), needsRotation: false };
  } catch {
    if (previousKey) return { plaintext: open(previousKey), needsRotation: true };
    throw new Error("Could not authenticate encrypted value");
  }
}

export function decryptString(value: string, aad: string): string;
export function decryptString(value: null, aad: string): null;
export function decryptString(value: string | null, aad: string): string | null;
export function decryptString(value: string | null, aad: string) {
  return value === null ? null : decrypt(value, aad).plaintext;
}

export function encryptJson(value: unknown, aad: string) {
  if (value === null) return null;
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error("Expected a JSON value");
  return encryptString(json, aad);
}

export function decryptJson<T>(value: string | null, aad: string): T | null {
  return value === null ? null : JSON.parse(decryptString(value, aad)) as T;
}

export function reencryptString(value: string, aad: string) {
  const { plaintext, needsRotation } = decrypt(value, aad);
  return needsRotation ? encryptString(plaintext, aad) : value;
}
