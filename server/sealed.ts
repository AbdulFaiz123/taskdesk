// Sealed tokens (website logins, sitelogins.ts): a 1Password service-account token of an on-request vault is
// encrypted to a P-256 key in the person's iPhone Secure Enclave (ios/Taskdesk/SiteLogins.swift) and only the
// ciphertext is stored on the server. Only the phone can open it, after Face ID.
//
// ECIES, the same on both ends (CryptoKit on the phone, node:crypto here and in the Mac's setup script):
//   ephemeral P-256 key pair → ECDH with the phone's key → HKDF-SHA256 (salt "taskdesk-logins/v1", info = the
//   ephemeral public key ‖ the phone's public key, 32 bytes) → AES-256-GCM, 12-byte nonce, the AAD names the person
//   and the vault (`aadFor`), so a ciphertext cannot be passed off as another vault's.
// Public keys are x9.63 (0x04 ‖ X ‖ Y, 65 bytes), base64. The box is nonce ‖ ciphertext ‖ tag (CryptoKit's
// `AES.GCM.SealedBox.combined`), base64.
import { createPublicKey, createCipheriv, createDecipheriv, createECDH, createHash, hkdfSync, randomBytes } from 'node:crypto';

export type Sealed = { v: 1; epk: string; box: string; kid: string };
const SALT = Buffer.from('taskdesk-logins/v1', 'utf8');

/** The AAD of a sealed token: binds it to the person and the vault it was made for. */
export const aadFor = (person: string, vault: string) => Buffer.from(`taskdesk-logins/v1/${person}/${vault}`, 'utf8');

/** 16 hex characters (64 bits) of the key's SHA-256, XXXX-XXXX-XXXX-XXXX: the code the phone and the setup script
 *  show to compare (long enough that a server cannot grind a key with the same code). */
export function keyCode(x963b64: string): string {
  const h = createHash('sha256').update(Buffer.from(x963b64, 'base64')).digest('hex').toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}`;
}

function checkKey(x963b64: string): Buffer {
  const raw = Buffer.from(String(x963b64 ?? ''), 'base64');
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('Not a P-256 public key.');
  // Throws for a point that is not on the curve.
  createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  return raw;
}

function keyOf(shared: Buffer, epk: Buffer, rpk: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', shared, SALT, Buffer.concat([epk, rpk]), 32));
}

/** Encrypts `plain` to the phone's public key. */
export function seal(recipientX963b64: string, plain: string, aad: Buffer): Sealed {
  const rpk = checkKey(recipientX963b64);
  const eph = createECDH('prime256v1');
  const epk = eph.generateKeys();
  const key = keyOf(eph.computeSecret(rpk), epk, rpk);
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(aad);
  const ct = Buffer.concat([c.update(Buffer.from(plain, 'utf8')), c.final()]);
  return { v: 1, epk: epk.toString('base64'), box: Buffer.concat([nonce, ct, c.getAuthTag()]).toString('base64'), kid: keyCode(recipientX963b64) };
}

/** Opens a sealed token with the private key (tests, the fake phone; the real phone does this in CryptoKit). */
export function open(privateKey: Buffer, recipientX963b64: string, s: Sealed, aad: Buffer): string {
  const rpk = checkKey(recipientX963b64);
  const epk = checkKey(s.epk);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privateKey);
  const key = keyOf(ecdh.computeSecret(epk), epk, rpk);
  const raw = Buffer.from(s.box, 'base64');
  if (raw.length < 12 + 16 + 1) throw new Error('Sealed box too short.');
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  d.setAAD(aad);
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8');
}

/** A sealed token as stored: the right shape, the right key. */
export function isSealed(v: unknown, recipientX963b64?: string): v is Sealed {
  const s = v as Sealed;
  if (!s || s.v !== 1 || typeof s.epk !== 'string' || typeof s.box !== 'string' || typeof s.kid !== 'string') return false;
  if (s.box.length > 8000 || s.epk.length > 200) return false;
  if (recipientX963b64 && s.kid !== keyCode(recipientX963b64)) return false;
  try {
    checkKey(s.epk);
    return true;
  } catch {
    return false;
  }
}

/** Whether a signed text names exactly this Mac key (parsed: the phone's JSON may escape differently). */
export function isMacKeyText(text: unknown, publicKey: string): text is string {
  if (typeof text !== 'string' || text.length > 400) return false;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    return o.v === 1 && o.kind === 'logins-mac-key' && o.key === publicKey && Object.keys(o).length === 3;
  } catch {
    return false;
  }
}
