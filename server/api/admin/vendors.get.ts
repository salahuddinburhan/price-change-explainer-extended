import { asc } from 'drizzle-orm'
import { vendors } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  return (await useDb()).select({ vendorId: vendors.vendorId, name: vendors.name, country: vendors.country }).from(vendors).orderBy(asc(vendors.vendorId)).all()
})
