import { asc } from 'drizzle-orm'
import { products } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'
import { defaultCostingDate } from '../../utils/comparison'

export default defineEventHandler(async (event) => {
  requireRole(event, ['procurement'])
  const db = await useDb()
  return db.select().from(products).orderBy(asc(products.productId)).all().map(p => ({
    productId: p.productId, description: p.description, sapCost: p.sapMaterialCost, sapCostingDate: p.sapCostingDate, oldCost: p.oldMaterialCost,
    oldCostingDate: p.oldCostingDate, defaultDate: defaultCostingDate(db, p.productId),
  }))
})
