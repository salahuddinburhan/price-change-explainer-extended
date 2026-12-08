import { listUsers } from '../../utils/accounts'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  return listUsers(await useDb())
})
