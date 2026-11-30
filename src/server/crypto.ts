import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/env";

const CIPHER_ALGORITHM = "aes-256-gcm";
const CIPHERTEXT_VERSION = "v1";
const CIPHERTEXT_DELIMITER = ":";
const CIPHERTEXT_PART_COUNT = 4;
const HEX_KEY_LENGTH = 64;
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;

type CipherEnvelope = {
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
};

const decodeKey = (key: string) => Buffer.from(key, key.length === HEX_KEY_LENGTH ? "hex" : "base64");
const currentKey = decodeKey(env.DATA_ENCRYPTION_KEY);
const previousKey = env.DATA_ENCRYPTION_KEY_PREV ? decodeKey(env.DATA_ENCRYPTION_KEY_PREV) : undefined;

function decodeBase64Url(part: string): Buffer {
  const decoded = Buffer.from(part, "base64url");
  if (decoded.toString("base64url") !== part) {
    throw new Error("Invalid encrypted value");
  }
  return decoded;
}

function parseEnvelope(value: string): CipherEnvelope {
  const parts = value.split(CIPHERTEXT_DELIMITER);
  if (parts.length !== CIPHERTEXT_PART_COUNT || parts[0] !== CIPHERTEXT_VERSION) {
    throw new Error("Invalid encrypted value");
  }
  const [iv, tag, ciphertext] = parts.slice(1).map(decodeBase64Url);
  if (iv.length !== IV_BYTE_LENGTH || tag.length !== AUTH_TAG_BYTE_LENGTH) {
    throw new Error("Invalid encrypted value");
  }
  return { iv, tag, ciphertext };
}

function decryptWithKey(envelope: CipherEnvelope, aad: string, key: Buffer): string {
  const decipher = createDecipheriv(CIPHER_ALGORITHM, key, envelope.iv, { authTagLength: AUTH_TAG_BYTE_LENGTH });
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(envelope.tag);
  return Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]).toString("utf8");
}

function decryptEnvelope(value: string, aad: string): { plaintext: string; needsRotation: boolean } {
  const envelope = parseEnvelope(value);
  try {
    return { plaintext: decryptWithKey(envelope, aad, currentKey), needsRotation: false };
  } catch {
    if (previousKey) {
      return { plaintext: decryptWithKey(envelope, aad, previousKey), needsRotation: true };
    }
    throw new Error("Could not authenticate encrypted value");
  }
}

export function encryptString(value: string, aad: string): string;
export function encryptString(value: null, aad: string): null;
export function encryptString(value: string | null, aad: string): string | null;
export function encryptString(value: string | null, aad: string) {
  if (value === null) return null;
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(CIPHER_ALGORITHM, currentKey, iv, { authTagLength: AUTH_TAG_BYTE_LENGTH });
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [
    CIPHERTEXT_VERSION,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(CIPHERTEXT_DELIMITER);
}

export function decryptString(value: string, aad: string): string;
export function decryptString(value: null, aad: string): null;
export function decryptString(value: string | null, aad: string): string | null;
export function decryptString(value: string | null, aad: string) {
  return value === null ? null : decryptEnvelope(value, aad).plaintext;
}

export function encryptJson(value: unknown, aad: string) {
  if (value === null) return null;
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new Error("Expected a JSON value");
  }
  return encryptString(json, aad);
}

export function decryptJson<T>(value: string | null, aad: string): T | null {
  return value === null ? null : JSON.parse(decryptString(value, aad)) as T;
}

export function reencryptString(value: string, aad: string) {
  const { plaintext, needsRotation } = decryptEnvelope(value, aad);
  return needsRotation ? encryptString(plaintext, aad) : value;
}
