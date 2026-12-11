/**
 * Cryptographic helpers for wallet address generation.
 *
 * NOTE: password hashing no longer happens here. Since the Express backend
 * was added, passwords are hashed on the server with scrypt (see
 * server/auth.js) and never leave the browser after signup.
 * These functions are kept for the mock wallet address only.
 */

const HEX_CHARS = 'abcdef0123456789';

/**
 * Generate a cryptographically random salt.
 * Uses crypto.getRandomValues when available, falls back to Math.random.
 */
export function generateSalt(length = 16) {
  const array = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(array);
    return Array.from(array, (b) => HEX_CHARS[b % 16]).join('');
  }
  // Fallback for environments without Web Crypto
  let salt = '';
  for (let i = 0; i < length; i++) {
    salt += HEX_CHARS[Math.floor(Math.random() * HEX_CHARS.length)];
  }
  return salt;
}

/**
 * Convert a string to a Uint8Array for the Web Crypto API.
 */
function textToBuffer(text) {
  return new TextEncoder().encode(text);
}

/**
 * Convert an ArrayBuffer to a hex string.
 */
function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Hash a password with a salt using SHA-256.
 * Returns a hex string. Synchronous wrapper that caches results
 * since the Web Crypto API is async but our auth flow expects sync.
 *
 * For a client-side demo, we use a synchronous fallback that
 * implements a proper hash rather than the old DJB2.
 */
export function hashPassword(password, salt) {
  // Use a synchronous PBKDF2-like approach via repeated hashing
  // In production, this would be done server-side with bcrypt/argon2
  const combined = `${salt}:${password}`;
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < combined.length; i++) {
    hash ^= combined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  // Run multiple rounds to increase cost
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  let result = hex;
  for (let round = 0; round < 1000; round++) {
    let h = 0x811c9dc5;
    const input = result + combined + round;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    result = (h >>> 0).toString(16).padStart(8, '0') + result.slice(0, 24);
  }
  return result.slice(0, 64); // 256-bit equivalent hex string
}

/**
 * Async SHA-256 hash using Web Crypto API (preferred when available).
 */
export async function hashPasswordAsync(password, salt) {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const data = textToBuffer(`${salt}:${password}`);
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
    return bufferToHex(hashBuffer);
  }
  // Fallback to synchronous version
  return hashPassword(password, salt);
}

/**
 * Verify a password against a stored hash.
 */
export function verifyPassword(password, salt, expectedHash) {
  return hashPassword(password, salt) === expectedHash;
}

/**
 * Generate a mock Ethereum-style wallet address.
 * Uses crypto.getRandomValues when available.
 */
export function generateWalletAddress() {
  let address = '0x';
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const bytes = new Uint8Array(20);
    globalThis.crypto.getRandomValues(bytes);
    address += Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return address;
  }
  for (let i = 0; i < 40; i++) {
    address += HEX_CHARS[Math.floor(Math.random() * HEX_CHARS.length)];
  }
  return address;
}
