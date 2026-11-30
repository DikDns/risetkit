import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const HASH_PREFIX = "scrypt";
const SALT_BYTE_LENGTH = 16;
const KEY_BYTE_LENGTH = 64;
const STORED_HASH_PATTERN = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;

const deriveKey = promisify<string, Buffer, number, Buffer>(scrypt);

export const passwordMaxLength = 1024;

export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_BYTE_LENGTH);
  const hash = await deriveKey(password, salt, KEY_BYTE_LENGTH);
  return `${HASH_PREFIX}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string | undefined) {
  const parts = STORED_HASH_PATTERN.exec(storedHash ?? "");
  const salt = parts ? Buffer.from(parts[1], "hex") : Buffer.alloc(SALT_BYTE_LENGTH);
  const expected = parts ? Buffer.from(parts[2], "hex") : Buffer.alloc(KEY_BYTE_LENGTH);
  const derived = await deriveKey(password, salt, KEY_BYTE_LENGTH);
  return timingSafeEqual(derived, expected) && parts !== null;
}
