import { eq } from 'drizzle-orm'
import { vendors } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, 'signed-in')
  const vendor = u.vendorId ? (await useDb()).select({ name: vendors.name }).from(vendors).where(eq(vendors.vendorId, u.vendorId)).get() : null
  return { id: u.id, name: u.name, email: u.email, role: u.role, vendorId: u.vendorId, vendorName: vendor?.name ?? null, mustChangePassword: u.mustChangePassword }
})
