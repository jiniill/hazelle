import { fromBase64, toBase64 } from '../base64';
const NONCE_BYTES = 12;
const encoder = new TextEncoder();

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function encodeText(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

// Sealed form: nonce ‖ AES-GCM ciphertext. The AAD binds the ciphertext to where it belongs.
export async function sealBytes(key: CryptoKey, plaintext: Uint8Array<ArrayBuffer>, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const nonce = randomBytes(NONCE_BYTES);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: encodeText(aad) }, key, plaintext);
  const sealed = new Uint8Array(NONCE_BYTES + ciphertext.byteLength);
  sealed.set(nonce);
  sealed.set(new Uint8Array(ciphertext), NONCE_BYTES);
  return sealed;
}

// null means the key or the AAD is wrong, or the ciphertext was altered: GCM cannot tell these apart.
export async function openBytes(key: CryptoKey, sealed: Uint8Array<ArrayBuffer>, aad: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: sealed.subarray(0, NONCE_BYTES), additionalData: encodeText(aad) },
      key,
      sealed.subarray(NONCE_BYTES),
    );
    return new Uint8Array(plaintext);
  } catch {
    return null;
  }
}

export function withFormat(format: number, sealed: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const body = new Uint8Array(1 + sealed.length);
  body[0] = format;
  body.set(sealed, 1);
  return body;
}

// A key derived from the vault key for one use alone, named by info.
export async function vaultSubkey(vaultKey: Uint8Array<ArrayBuffer>, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', vaultKey, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encodeText(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, plaintext: Uint8Array<ArrayBuffer>, aad: string): Promise<string> {
  return toBase64(await sealBytes(key, plaintext, aad));
}

export async function open(key: CryptoKey, sealed: string, aad: string): Promise<Uint8Array<ArrayBuffer> | null> {
  return openBytes(key, fromBase64(sealed), aad);
}
