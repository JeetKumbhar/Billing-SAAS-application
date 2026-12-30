import { z } from 'zod'

export const loginBody = z.strictObject({
  identifier: z.string().min(1, 'Enter your email or mobile number.').max(254),
  password: z.string().min(1, 'Enter your password.').max(128),
})

export const selectBusinessBody = z.strictObject({ membershipId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid selection.') })

export const changePasswordBody = z.strictObject({
  currentPassword: z.string().min(1, 'Enter your current password.').max(128),
  newPassword: z.string().max(128, 'Password is too long.'),
})
