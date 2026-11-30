import { randomBytes } from "node:crypto";

const KEY_BYTE_LENGTH = 32;

const generateBase64Key = () => randomBytes(KEY_BYTE_LENGTH).toString("base64");

console.log(`AUTH_SECRET=${generateBase64Key()}`);
console.log(`DATA_ENCRYPTION_KEY=${generateBase64Key()}`);
