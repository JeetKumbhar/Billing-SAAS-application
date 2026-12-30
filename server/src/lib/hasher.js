import argon2 from 'argon2'

export function createHasher(options) {
  const opts = { type: argon2.argon2id, ...options }
  return {
    hash: (plain) => argon2.hash(plain, opts),
    async verify(hash, plain) {
      try {
        return await argon2.verify(hash, plain)
      } catch {
        return false
      }
    },
  }
}
