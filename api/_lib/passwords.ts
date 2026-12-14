import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

type ScryptAsync = (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options?: { N?: number; r?: number; p?: number },
) => Promise<Buffer>;
const scryptAsync = promisify(scrypt) as unknown as ScryptAsync;

/**
 * Password hashing (server-only), built on Node's crypto.scrypt — no extra
 * dependency. Stored format: scrypt$N$r$p$saltHex$hashHex
 * Phase 3 login verification must use verifyPassword() from this module and
 * must never compare plaintext.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

export async function hashPassword(plain: string): Promise<string> {
  if (!plain || plain.length < 8) throw new Error("Password must be at least 8 characters");
  const salt = randomBytes(16);
  const derived = (await scryptAsync(plain, salt, KEYLEN, { N, r: R, p: P })) as Buffer;
  return `scrypt$${N}$${R}$${P}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nStr, rStr, pStr, saltHex, hashHex] = parts;
  const expected = Buffer.from(hashHex, "hex");
  let derived: Buffer;
  try {
    derived = (await scryptAsync(plain, Buffer.from(saltHex, "hex"), expected.length, {
      N: Number(nStr),
      r: Number(rStr),
      p: Number(pStr),
    })) as Buffer;
  } catch {
    return false;
  }
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}
