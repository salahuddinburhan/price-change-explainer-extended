// Every submission of THIS supplier (vendor from the session, never from the request).
import { supplierHistory } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['supplier'])
  return supplierHistory(await useDb(), u.vendorId!)
})
