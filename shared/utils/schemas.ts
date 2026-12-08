// zod schemas shared by the pages and the server routes: the same rules are checked in the
// browser and again on the server (readValidatedBody).
import { z } from 'zod'
import { CURRENCIES, DECIMAL_RE } from './money'
import { isValidIsoDate } from './dates'

export const ROLES = ['supplier', 'item_manager', 'procurement', 'admin'] as const
export type Role = (typeof ROLES)[number]

const trimmed = (max: number) => z.string().trim().max(max)

export const priceSchema = z.string().trim()
  .regex(DECIMAL_RE, 'Enter a price like 12.50 (digits and a dot, up to 6 decimals).')
  .refine(v => Number.parseFloat(v) > 0, 'The price must be more than zero.')

export const isoDateSchema = z.string().trim().refine(isValidIsoDate, 'Enter a real date (YYYY-MM-DD).')

export const submissionSchema = z.object({
  materialId: z.string().trim().regex(/^\d{1,18}$/, 'Choose an item.'),
  price: priceSchema,
  currency: z.enum(CURRENCIES, { message: 'Choose a currency.' }),
  per: z.union([z.literal(1), z.literal(100), z.literal(1000)], { message: 'Price per must be 1, 100 or 1000 units.' }),
  effectiveDate: isoDateSchema,
  reason: trimmed(1000).min(10, 'Give the reason for the change (at least 10 characters).'),
  idempotencyKey: z.string().uuid('Reload the page and try again.'),
})
export type SubmissionInput = z.infer<typeof submissionSchema>

export const decisionSchema = z.object({
  submissionId: z.number().int().positive(),
  decision: z.enum(['approved', 'rejected']),
  reason: trimmed(500).optional().default(''),
  secondsSpent: z.number().int().min(0).max(86400).optional(),
  checklist: z.object({
    reasonClear: z.boolean(),
    matchesDirection: z.boolean(),
    dateSensible: z.boolean(),
  }).optional(),
}).refine(d => d.decision === 'approved' || d.reason.length >= 5, {
  message: 'Give a reason for the rejection (at least 5 characters).', path: ['reason'],
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter your work email address.').max(200),
  password: z.string().min(1, 'Enter your password.').max(200),
})

export const passwordSchema = z.string().min(12, 'Use at least 12 characters.').max(200)

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a work email address.').max(200),
  name: trimmed(120).min(2, 'Enter the person\'s name.'),
  role: z.enum(ROLES),
  vendorId: z.string().trim().regex(/^\d{1,10}$/).optional().nullable(),
}).refine(u => u.role !== 'supplier' || !!u.vendorId, {
  message: 'A supplier account must be linked to an SAP vendor.', path: ['vendorId'],
})

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
})

export const productQuerySchema = z.object({
  productId: z.string().trim().regex(/^\d{1,18}$/),
  date: isoDateSchema.optional(),
})
