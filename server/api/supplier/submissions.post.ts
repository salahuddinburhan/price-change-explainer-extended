// New price submission. Validated with the same zod schema as the form; vendor from the session.
import { submissionSchema } from '../../../shared/utils/schemas'
import { createSubmission } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { actorOf, body, fail, requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['supplier'])
  const input = await body(event, submissionSchema)
  try {
    const r = createSubmission(await useDb(), actorOf(event, u), u.vendorId!, input, useSettings().largeChangePct)
    setResponseStatus(event, r.duplicate ? 200 : 201)
    const s = r.submission
    return { id: s.id, duplicate: r.duplicate, status: s.status, changePct: s.changePct, flagged: s.flaggedLargeChange, previousPrice: s.previousPrice, previousCurrency: s.previousCurrency, previousPer: s.previousPer }
  }
  catch (e) { fail(e) }
})
