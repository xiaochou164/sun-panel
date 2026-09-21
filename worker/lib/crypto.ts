const encoder = new TextEncoder()

export function randomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return bytes
}

export function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(normalized)
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

export async function sha256(value: string | ArrayBuffer): Promise<string> {
  const input = typeof value === 'string' ? encoder.encode(value) : value
  const digest = await crypto.subtle.digest('SHA-256', input)
  return base64Url(new Uint8Array(digest))
}

export async function secureToken(size = 32): Promise<string> {
  return base64Url(randomBytes(size))
}

export async function hashPassword(password: string): Promise<string> {
  // Cloudflare Workers Web Crypto rejects PBKDF2 iteration counts above 100,000.
  const iterations = 100_000
  const salt = randomBytes(16)
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256)
  return `pbkdf2$${iterations}$${base64Url(salt)}$${base64Url(new Uint8Array(bits))}`
}

export async function verifyPassword(password: string, stored: string): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!stored.startsWith('pbkdf2$'))
    return { valid: false, needsUpgrade: false }
  const [, iterationsValue, saltValue, digestValue] = stored.split('$')
  const iterations = Number(iterationsValue)
  if (!iterations || !saltValue || !digestValue)
    return { valid: false, needsUpgrade: false }
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromBase64Url(saltValue), iterations, hash: 'SHA-256' }, key, 256)
  const actual = new Uint8Array(bits)
  const expected = fromBase64Url(digestValue)
  let mismatch = actual.length ^ expected.length
  for (let i = 0; i < Math.min(actual.length, expected.length); i++) mismatch |= actual[i] ^ expected[i]
  return { valid: mismatch === 0, needsUpgrade: iterations < 100_000 }
}

export async function legacyPasswordHash(password: string): Promise<string> {
  // The Go service used MD5(MD5(MD5(password))). This is only for one-time migration.
  const md5 = (input: string) => md5Hex(encoder.encode(input))
  const first = await md5(password)
  const second = await md5(first)
  return md5(second)
}

// Web Crypto intentionally omits MD5. This small implementation is isolated to
// the legacy compatibility path and is never used for new credentials.
function md5Hex(message: Uint8Array): string {
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
  const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0)
  const length = (((message.length + 8) >>> 6) + 1) * 16
  const words = new Uint32Array(length)
  for (let i = 0; i < message.length; i++) words[i >>> 2] |= message[i] << ((i % 4) * 8)
  words[message.length >>> 2] |= 0x80 << ((message.length % 4) * 8)
  words[length - 2] = (message.length * 8) >>> 0
  words[length - 1] = Math.floor(message.length / 0x20000000)
  let a0 = 0x67452301; let b0 = 0xEFCDAB89; let c0 = 0x98BADCFE; let d0 = 0x10325476
  const leftRotate = (value: number, amount: number) => (value << amount) | (value >>> (32 - amount))
  for (let offset = 0; offset < words.length; offset += 16) {
    let a = a0; let b = b0; let c = c0; let d = d0
    for (let i = 0; i < 64; i++) {
      let f: number; let g: number
      if (i < 16) { f = (b & c) | (~b & d); g = i }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16 }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16 }
      else { f = c ^ (b | ~d); g = (7 * i) % 16 }
      const temp = d; d = c; c = b
      b = (b + leftRotate((a + f + constants[i] + words[offset + g]) >>> 0, shifts[(i < 16 ? 0 : i < 32 ? 4 : i < 48 ? 8 : 12) + (i % 4)])) >>> 0
      a = temp
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0
  }
  return [a0, b0, c0, d0].map(value => Array.from({ length: 4 }, (_, i) => ((value >>> (i * 8)) & 0xFF).toString(16).padStart(2, '0')).join('')).join('')
}
