// Only the items this supplier supplies (vendor_items from SAP). Scoped by the session's vendor.
import { allowedItems } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['supplier'])
  return { items: allowedItems(await useDb(), u.vendorId!), largeChangePct: useSettings().largeChangePct }
})
