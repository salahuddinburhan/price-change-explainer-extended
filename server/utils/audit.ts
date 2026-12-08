// One function for every write that must be audited (PR-4). The table is append-only:
// triggers in migration 0002 abort any UPDATE or DELETE.
import type { Db } from '../db/client'
import { auditLog } from '../db/schema'

export interface Actor { userId: number | null, email: string | null, requestId?: string | null, ip?: string | null }
export const SYSTEM: Actor = { userId: null, email: 'system', requestId: null, ip: null }

export type AuditAction =
  | 'login' | 'login.failed' | 'login.locked' | 'logout' | 'password.changed' | 'password.reset'
  | 'user.created' | 'user.disabled' | 'user.enabled' | 'user.vendor_linked'
  | 'submission.created' | 'submission.approved' | 'submission.rejected' | 'price.changed' | 'submission.in_sap'
  | 'sap_export.created' | 'import.run' | 'backup.created' | 'restore.done' | 'ai.explain'

const j = (v: unknown) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v))

export function writeAudit(db: Db, actor: Actor, action: AuditAction, entity: string, entityId: string | number | null,
  change: { old?: unknown, new?: unknown, reason?: string | null } = {}) {
  db.insert(auditLog).values({
    at: new Date().toISOString(), userId: actor.userId, userEmail: actor.email, action, entity,
    entityId: entityId === null ? null : String(entityId), oldValue: j(change.old), newValue: j(change.new),
    reason: change.reason ?? null, requestId: actor.requestId ?? null, ip: actor.ip ?? null,
  }).run()
}
