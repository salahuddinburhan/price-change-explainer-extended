// Drizzle table definitions (typed queries). The tables themselves are created by the SQL
// migrations in server/db/migrations/ (they also hold the CHECKs and the audit-log triggers).
import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core'

const ts = (name: string) => text(name)

export const items = sqliteTable('items', {
  materialId: text('material_id').primaryKey(),
  description: text('description').notNull(),
  materialType: text('material_type').notNull(),
  materialGroup: text('material_group').notNull(),
  baseUom: text('base_uom').notNull(),
  updatedAt: ts('updated_at').notNull(),
})

export const vendors = sqliteTable('vendors', {
  vendorId: text('vendor_id').primaryKey(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  city: text('city').notNull(),
  orderCurrency: text('order_currency').notNull(),
  updatedAt: ts('updated_at').notNull(),
})

export const vendorItems = sqliteTable('vendor_items', {
  vendorId: text('vendor_id').notNull(),
  materialId: text('material_id').notNull(),
}, t => [primaryKey({ columns: [t.vendorId, t.materialId] })])

export const products = sqliteTable('products', {
  productId: text('product_id').primaryKey(),
  description: text('description').notNull(),
  sapCostingDate: text('sap_costing_date'),
  sapMaterialCost: text('sap_material_cost'),
  oldCostingDate: text('old_costing_date'),
  oldMaterialCost: text('old_material_cost'),
  oldSource: text('old_source'),
  updatedAt: ts('updated_at').notNull(),
})

export const bomLines = sqliteTable('bom_lines', {
  productId: text('product_id').notNull(),
  itemNo: text('item_no').notNull(),
  componentId: text('component_id').notNull(),
  qty: text('qty').notNull(),
  uom: text('uom').notNull(),
  validFrom: text('valid_from'),
}, t => [primaryKey({ columns: [t.productId, t.itemNo] })])

export const sapPrices = sqliteTable('sap_prices', {
  id: integer('id').primaryKey(),
  vendorId: text('vendor_id').notNull(),
  materialId: text('material_id').notNull(),
  netPriceSap: text('net_price_sap').notNull(),
  netPrice: text('net_price').notNull(),
  priceSource: text('price_source', { enum: ['price_list', 'sap'] }).notNull(),
  currency: text('currency').notNull(),
  per: integer('per').notNull(),
  validFrom: text('valid_from').notNull(),
  validTo: text('valid_to').notNull(),
  sourceRef: text('source_ref').notNull(),
})

export const fxRates = sqliteTable('fx_rates', {
  fromCurrency: text('from_currency').notNull(),
  toCurrency: text('to_currency').notNull(),
  validFrom: text('valid_from').notNull(),
  rate: text('rate').notNull(),
}, t => [primaryKey({ columns: [t.fromCurrency, t.toCurrency, t.validFrom] })])

export const sapCostedBom = sqliteTable('sap_costed_bom', {
  productId: text('product_id').notNull(),
  itemNo: text('item_no').notNull(),
  componentId: text('component_id').notNull(),
  description: text('description').notNull(),
  qty: text('qty').notNull(),
  uom: text('uom').notNull(),
  unitCost: text('unit_cost').notNull(),
  value: text('value').notNull(),
  currency: text('currency').notNull(),
  sourceRef: text('source_ref').notNull(),
}, t => [primaryKey({ columns: [t.productId, t.itemNo] })])

export const oldBomLines = sqliteTable('old_bom_lines', {
  productId: text('product_id').notNull(),
  itemNo: text('item_no').notNull(),
  materialId: text('material_id').notNull(),
  description: text('description').notNull(),
  qty: text('qty'),
  unitCost: text('unit_cost'),
  extCost: text('ext_cost').notNull(),
  sourceRef: text('source_ref').notNull(),
}, t => [primaryKey({ columns: [t.productId, t.itemNo] })])

export const pricelistEntries = sqliteTable('pricelist_entries', {
  id: integer('id').primaryKey(),
  materialId: text('material_id').notNull(),
  vendorId: text('vendor_id'),
  supplierRaw: text('supplier_raw').notNull(),
  effectiveDate: text('effective_date'),
  currency: text('currency').notNull(),
  price: text('price'),
  per: integer('per'),
  remark: text('remark').notNull(),
  reasonStatus: text('reason_status', { enum: ['explained', 'vague', 'none', 'no_reply'] }).notNull(),
  noReply: integer('no_reply', { mode: 'boolean' }).notNull(),
  flags: text('flags').notNull(),
  sourceRef: text('source_ref').notNull(),
})

export const importRuns = sqliteTable('import_runs', {
  id: integer('id').primaryKey(),
  startedAt: ts('started_at').notNull(),
  finishedAt: ts('finished_at'),
  status: text('status', { enum: ['running', 'ok', 'failed'] }).notNull(),
  startedBy: integer('started_by'),
  files: text('files').notNull(),
  counts: text('counts').notNull(),
  flagsCount: integer('flags_count').notNull(),
  reconciled: integer('reconciled').notNull(),
  error: text('error'),
})

export const importFlags = sqliteTable('import_flags', {
  id: integer('id').primaryKey(),
  runId: integer('run_id').notNull(),
  kind: text('kind').notNull(),
  severity: text('severity', { enum: ['info', 'warning', 'error'] }).notNull(),
  message: text('message').notNull(),
  sourceRef: text('source_ref').notNull(),
  value: text('value').notNull(),
})

export const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: text('role', { enum: ['supplier', 'item_manager', 'procurement', 'admin'] }).notNull(),
  vendorId: text('vendor_id'),
  status: text('status', { enum: ['active', 'disabled'] }).notNull(),
  passwordHash: text('password_hash').notNull(),
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull(),
  failedLogins: integer('failed_logins').notNull(),
  lockedUntil: ts('locked_until'),
  createdAt: ts('created_at').notNull(),
  disabledAt: ts('disabled_at'),
  lastLoginAt: ts('last_login_at'),
})

export const submissions = sqliteTable('submissions', {
  id: integer('id').primaryKey(),
  vendorId: text('vendor_id').notNull(),
  materialId: text('material_id').notNull(),
  price: text('price').notNull(),
  currency: text('currency').notNull(),
  per: integer('per').notNull(),
  effectiveDate: text('effective_date').notNull(),
  reason: text('reason').notNull(),
  status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull(),
  previousPrice: text('previous_price'),
  previousCurrency: text('previous_currency'),
  previousPer: integer('previous_per'),
  previousSource: text('previous_source'),
  changePct: text('change_pct'),
  flaggedLargeChange: integer('flagged_large_change', { mode: 'boolean' }).notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  submittedBy: integer('submitted_by').notNull(),
  createdAt: ts('created_at').notNull(),
  firstOpenedAt: ts('first_opened_at'),
  inSapAt: ts('in_sap_at'),
  inSapRunId: integer('in_sap_run_id'),
})

export const decisions = sqliteTable('decisions', {
  id: integer('id').primaryKey(),
  submissionId: integer('submission_id').notNull(),
  decidedBy: integer('decided_by').notNull(),
  decision: text('decision', { enum: ['approved', 'rejected'] }).notNull(),
  reason: text('reason').notNull(),
  checklist: text('checklist').notNull(),
  secondsSpent: integer('seconds_spent'),
  decidedAt: ts('decided_at').notNull(),
})

export const itemLatestPrice = sqliteTable('item_latest_price', {
  vendorId: text('vendor_id').notNull(),
  materialId: text('material_id').notNull(),
  submissionId: integer('submission_id').notNull(),
  price: text('price').notNull(),
  currency: text('currency').notNull(),
  per: integer('per').notNull(),
  effectiveDate: text('effective_date').notNull(),
  reason: text('reason').notNull(),
  updatedAt: ts('updated_at').notNull(),
}, t => [primaryKey({ columns: [t.vendorId, t.materialId] })])

export const sapExports = sqliteTable('sap_exports', {
  id: integer('id').primaryKey(),
  fileName: text('file_name').notNull(),
  rows: integer('rows').notNull(),
  content: text('content').notNull(),
  createdBy: integer('created_by').notNull(),
  createdAt: ts('created_at').notNull(),
})

export const sapExportRows = sqliteTable('sap_export_rows', {
  exportId: integer('export_id').notNull(),
  submissionId: integer('submission_id').notNull(),
}, t => [primaryKey({ columns: [t.exportId, t.submissionId] })])

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey(),
  at: ts('at').notNull(),
  userId: integer('user_id'),
  userEmail: text('user_email'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reason: text('reason'),
  requestId: text('request_id'),
  ip: text('ip'),
})

export const aiCalls = sqliteTable('ai_calls', {
  id: integer('id').primaryKey(),
  at: ts('at').notNull(),
  mytDate: text('myt_date').notNull(),
  userId: integer('user_id').notNull(),
  productId: text('product_id').notNull(),
  costingDate: text('costing_date').notNull(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  costUsd: text('cost_usd'),
  costMyr: text('cost_myr'),
  latencyMs: integer('latency_ms'),
  attempts: integer('attempts').notNull(),
  outcome: text('outcome', { enum: ['ai', 'fallback'] }).notNull(),
  fallbackReason: text('fallback_reason'),
  validation: text('validation').notNull(),
  requestId: text('request_id'),
})

export const outbox = sqliteTable('outbox', {
  id: integer('id').primaryKey(),
  at: ts('at').notNull(),
  toUserId: integer('to_user_id'),
  toEmail: text('to_email').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  submissionId: integer('submission_id'),
  readAt: ts('read_at'),
})
