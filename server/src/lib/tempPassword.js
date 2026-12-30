import { randomInt } from 'node:crypto'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789' // no look-alike characters

// One-time password shown once to the Admin, who passes it to the user. The user must change it at first sign-in.
export function generateTempPassword(length = 14) {
  let out = ''
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)]
  return out
}
