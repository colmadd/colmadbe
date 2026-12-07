import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { Express } from "express"
import mongoose, { Schema, type Model } from "mongoose"

import type { Lead } from "./models.js"
import { LeadModel } from "./models.js"
import { UPLOADS_DIR } from "./paths.js"
import { createPdfDocument } from "./pdf.js"

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export type ExpenseStatus = "pending" | "approved" | "rejected" | "paid"
export type PaymentMethod =
  | "cash"
  | "card"
  | "eft"
  | "debit_order"
  | "petty_cash"
  | "other"

export type ExpenseCategory = {
  id: string
  name: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export type ExpenseReceipt = {
  publicId: string
  url: string
  thumbUrl?: string
  fileName: string
  mimeType: string
  uploadedAt: string
}

export type Expense = {
  id: string
  expenseId: string
  title: string
  categoryId: string
  categoryName: string
  amount: number
  currency: string
  expenseDate: string
  submittedBy: string
  paymentMethod: PaymentMethod
  description: string
  vendor: string
  notes: string
  status: ExpenseStatus
  receipt?: ExpenseReceipt | null
  vehicleLeadId?: string
  vehicleLabel?: string
  rejectReason?: string
  approvedBy?: string
  approvedAt?: string
  rejectedBy?: string
  rejectedAt?: string
  paidBy?: string
  paidAt?: string
  createdAt: string
  updatedAt: string
  archived?: boolean
}

export type FinanceAudit = {
  id: string
  action: string
  entityType: "expense" | "category" | "invoice" | "payment" | "finance"
  entityId: string
  actor: string
  detail: string
  createdAt: string
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Vehicle Fuel",
  "Vehicle Maintenance",
  "Vehicle Repairs",
  "Spare Parts",
  "Staff Salaries",
  "Office Rent",
  "Electricity",
  "Internet",
  "Marketing",
  "Transportation",
  "Insurance",
  "Cleaning",
  "Miscellaneous",
] as const

export const PAYMENT_METHODS: PaymentMethod[] = [
  "cash",
  "card",
  "eft",
  "debit_order",
  "petty_cash",
  "other",
]

export const EXPENSE_STATUSES: ExpenseStatus[] = ["pending", "approved", "rejected", "paid"]

/* -------------------------------------------------------------------------- */
/* Schemas                                                                    */
/* -------------------------------------------------------------------------- */

const categorySchema = new Schema<ExpenseCategory>(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    active: { type: Boolean, default: true, index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
)

const receiptSchema = new Schema(
  {
    publicId: String,
    url: String,
    thumbUrl: String,
    fileName: String,
    mimeType: String,
    uploadedAt: String,
  },
  { _id: false }
)

const expenseSchema = new Schema<Expense>(
  {
    id: { type: String, required: true, unique: true, index: true },
    expenseId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    categoryId: { type: String, required: true, index: true },
    categoryName: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "ZAR" },
    expenseDate: { type: String, required: true, index: true },
    submittedBy: { type: String, required: true, index: true },
    paymentMethod: {
      type: String,
      enum: PAYMENT_METHODS,
      default: "cash",
      index: true,
    },
    description: { type: String, default: "" },
    vendor: { type: String, default: "" },
    notes: { type: String, default: "" },
    status: {
      type: String,
      enum: EXPENSE_STATUSES,
      default: "pending",
      index: true,
    },
    receipt: { type: receiptSchema, default: null },
    vehicleLeadId: { type: String, index: true },
    vehicleLabel: String,
    rejectReason: String,
    approvedBy: String,
    approvedAt: String,
    rejectedBy: String,
    rejectedAt: String,
    paidBy: String,
    paidAt: String,
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
    archived: { type: Boolean, default: false, index: true },
  },
  { versionKey: false }
)

const auditSchema = new Schema<FinanceAudit>(
  {
    id: { type: String, required: true, unique: true, index: true },
    action: { type: String, required: true, index: true },
    entityType: {
      type: String,
      enum: ["expense", "category", "invoice", "payment", "finance"],
      required: true,
    },
    entityId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    detail: { type: String, default: "" },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false }
)

export const ExpenseCategoryModel: Model<ExpenseCategory> =
  (mongoose.models.ExpenseCategory as Model<ExpenseCategory>) ||
  mongoose.model<ExpenseCategory>("ExpenseCategory", categorySchema)

export const ExpenseModel: Model<Expense> =
  (mongoose.models.Expense as Model<Expense>) || mongoose.model<Expense>("Expense", expenseSchema)

export const FinanceAuditModel: Model<FinanceAudit> =
  (mongoose.models.FinanceAudit as Model<FinanceAudit>) ||
  mongoose.model<FinanceAudit>("FinanceAudit", auditSchema)

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function nowIso() {
  return new Date().toISOString()
}

function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`
}

function makeExpenseCode() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase()
  return `EXP-${y}${m}${day}-${rand}`
}

function parseAmount(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Math.round(v * 100) / 100)
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/,/g, ""))
    if (Number.isFinite(n)) return Math.max(0, Math.round(n * 100) / 100)
  }
  return undefined
}

function inRange(isoDate: string | undefined, from?: string, to?: string) {
  if (!isoDate) return false
  const d = isoDate.slice(0, 10)
  if (from && d < from.slice(0, 10)) return false
  if (to && d > to.slice(0, 10)) return false
  return true
}

function vehicleLabelFromLead(lead: Lead) {
  const v = [lead.vehicle?.year, lead.vehicle?.make, lead.vehicle?.model].filter(Boolean).join(" ")
  const plate = lead.vehicle?.plate?.trim()
  return plate ? `${v || "Vehicle"} · ${plate}` : v || lead.customer?.name || lead.id
}

export async function writeFinanceAudit(
  action: string,
  entityType: FinanceAudit["entityType"],
  entityId: string,
  actor: string,
  detail = ""
) {
  const row: FinanceAudit = {
    id: newId("aud"),
    action,
    entityType,
    entityId,
    actor: actor || "admin",
    detail: detail.slice(0, 500),
    createdAt: nowIso(),
  }
  await FinanceAuditModel.create(row)
  return row
}

/* -------------------------------------------------------------------------- */
/* Categories                                                                 */
/* -------------------------------------------------------------------------- */

export async function ensureDefaultCategories() {
  const count = await ExpenseCategoryModel.countDocuments()
  if (count > 0) return
  const ts = nowIso()
  await ExpenseCategoryModel.insertMany(
    DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
      id: newId("cat"),
      name,
      active: true,
      createdAt: ts,
      updatedAt: ts,
    }))
  )
}

export async function listCategories(includeInactive = false) {
  await ensureDefaultCategories()
  const q = includeInactive ? {} : { active: true }
  return ExpenseCategoryModel.find(q).sort({ name: 1 }).lean<ExpenseCategory[]>()
}

export async function createCategory(name: string, actor = "admin") {
  const trimmed = name.trim().slice(0, 80)
  if (!trimmed) throw new Error("Category name required")
  const exists = await ExpenseCategoryModel.findOne({
    name: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  }).lean()
  if (exists) throw new Error("Category already exists")
  const ts = nowIso()
  const row: ExpenseCategory = {
    id: newId("cat"),
    name: trimmed,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  }
  await ExpenseCategoryModel.create(row)
  await writeFinanceAudit("category_created", "category", row.id, actor, trimmed)
  return row
}

export async function updateCategory(
  id: string,
  patch: { name?: string; active?: boolean },
  actor = "admin"
) {
  const doc = await ExpenseCategoryModel.findOne({ id })
  if (!doc) return null
  if (typeof patch.name === "string" && patch.name.trim()) {
    doc.name = patch.name.trim().slice(0, 80)
  }
  if (typeof patch.active === "boolean") doc.active = patch.active
  doc.updatedAt = nowIso()
  await doc.save()
  await writeFinanceAudit(
    patch.active === false ? "category_deactivated" : "category_updated",
    "category",
    id,
    actor,
    doc.name
  )
  return doc.toObject()
}

/* -------------------------------------------------------------------------- */
/* Expenses                                                                   */
/* -------------------------------------------------------------------------- */

export type ExpenseQuery = {
  q?: string
  categoryId?: string
  submittedBy?: string
  status?: ExpenseStatus | "all"
  paymentMethod?: PaymentMethod | "all"
  from?: string
  to?: string
  vehicleLeadId?: string
  sort?: "amount_asc" | "amount_desc" | "date_asc" | "date_desc"
  page?: number
  limit?: number
}

export async function listExpenses(query: ExpenseQuery = {}) {
  const filter: Record<string, unknown> = { archived: { $ne: true } }
  if (query.categoryId) filter.categoryId = query.categoryId
  if (query.submittedBy) filter.submittedBy = query.submittedBy
  if (query.status && query.status !== "all") filter.status = query.status
  if (query.paymentMethod && query.paymentMethod !== "all") filter.paymentMethod = query.paymentMethod
  if (query.vehicleLeadId) filter.vehicleLeadId = query.vehicleLeadId
  if (query.from || query.to) {
    filter.expenseDate = {}
    if (query.from) (filter.expenseDate as Record<string, string>).$gte = query.from.slice(0, 10)
    if (query.to) (filter.expenseDate as Record<string, string>).$lte = query.to.slice(0, 10)
  }
  if (query.q?.trim()) {
    const rx = new RegExp(query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    filter.$or = [
      { title: rx },
      { expenseId: rx },
      { submittedBy: rx },
      { vendor: rx },
      { categoryName: rx },
      { description: rx },
      { vehicleLabel: rx },
    ]
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    amount_asc: { amount: 1 },
    amount_desc: { amount: -1 },
    date_asc: { expenseDate: 1 },
    date_desc: { expenseDate: -1 },
  }
  const sort = sortMap[query.sort || "date_desc"] || sortMap.date_desc
  const page = Math.max(1, query.page || 1)
  const limit = Math.min(100, Math.max(1, query.limit || 20))
  const skip = (page - 1) * limit

  const [items, total] = await Promise.all([
    ExpenseModel.find(filter).sort(sort).skip(skip).limit(limit).lean<Expense[]>(),
    ExpenseModel.countDocuments(filter),
  ])

  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) }
}

export async function expenseSummary() {
  const rows = await ExpenseModel.find({ archived: { $ne: true } }).lean<Expense[]>()
  const startMonth = new Date()
  startMonth.setDate(1)
  const monthKey = startMonth.toISOString().slice(0, 7)
  const total = rows.reduce((s, e) => s + e.amount, 0)
  const thisMonth = rows
    .filter((e) => e.expenseDate.slice(0, 7) === monthKey)
    .reduce((s, e) => s + e.amount, 0)
  const pending = rows.filter((e) => e.status === "pending")
  const approved = rows.filter((e) => e.status === "approved")
  const rejected = rows.filter((e) => e.status === "rejected")
  const paid = rows.filter((e) => e.status === "paid")
  const pendingReimburse = approved.reduce((s, e) => s + e.amount, 0)
  return {
    totalExpenses: total,
    expensesThisMonth: thisMonth,
    pendingApproval: pending.length,
    pendingApprovalAmount: pending.reduce((s, e) => s + e.amount, 0),
    approvedExpenses: approved.length,
    approvedAmount: approved.reduce((s, e) => s + e.amount, 0),
    rejectedExpenses: rejected.length,
    rejectedAmount: rejected.reduce((s, e) => s + e.amount, 0),
    paidExpenses: paid.length,
    paidAmount: paid.reduce((s, e) => s + e.amount, 0),
    pendingReimbursements: pendingReimburse,
  }
}

export async function getExpense(id: string) {
  return ExpenseModel.findOne({ id, archived: { $ne: true } }).lean<Expense | null>()
}

export async function createExpense(
  input: {
    title: string
    categoryId: string
    amount: number | string
    expenseDate: string
    submittedBy: string
    paymentMethod?: PaymentMethod
    description?: string
    vendor?: string
    notes?: string
    vehicleLeadId?: string
  },
  actor = "admin"
) {
  const title = String(input.title || "").trim().slice(0, 160)
  if (!title) throw new Error("Expense title required")
  const amount = parseAmount(input.amount)
  if (amount === undefined) throw new Error("Valid amount required")
  const expenseDate = String(input.expenseDate || "").slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) throw new Error("Expense date required (YYYY-MM-DD)")
  const submittedBy = String(input.submittedBy || "").trim().slice(0, 80) || "Admin"
  const cat = await ExpenseCategoryModel.findOne({ id: input.categoryId, active: true }).lean<ExpenseCategory | null>()
  if (!cat) throw new Error("Select a valid category")

  let vehicleLeadId = ""
  let vehicleLabel = ""
  if (input.vehicleLeadId) {
    const lead = await LeadModel.findOne({ id: input.vehicleLeadId }).lean<Lead | null>()
    if (lead) {
      vehicleLeadId = lead.id
      vehicleLabel = vehicleLabelFromLead(lead)
    }
  }

  const method = PAYMENT_METHODS.includes(input.paymentMethod as PaymentMethod)
    ? (input.paymentMethod as PaymentMethod)
    : "cash"

  const ts = nowIso()
  const row: Expense = {
    id: newId("exp"),
    expenseId: makeExpenseCode(),
    title,
    categoryId: cat.id,
    categoryName: cat.name,
    amount,
    currency: "ZAR",
    expenseDate,
    submittedBy,
    paymentMethod: method,
    description: String(input.description || "").trim().slice(0, 1000),
    vendor: String(input.vendor || "").trim().slice(0, 120),
    notes: String(input.notes || "").trim().slice(0, 1000),
    status: "pending",
    receipt: null,
    vehicleLeadId: vehicleLeadId || undefined,
    vehicleLabel: vehicleLabel || undefined,
    createdAt: ts,
    updatedAt: ts,
    archived: false,
  }
  await ExpenseModel.create(row)
  await writeFinanceAudit("expense_created", "expense", row.id, actor, `${row.expenseId} · ${row.title}`)
  return row
}

export async function updateExpense(
  id: string,
  patch: Partial<{
    title: string
    categoryId: string
    amount: number | string
    expenseDate: string
    submittedBy: string
    paymentMethod: PaymentMethod
    description: string
    vendor: string
    notes: string
    vehicleLeadId: string | null
  }>,
  actor = "admin"
) {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  if (doc.status === "paid") throw new Error("Paid expenses cannot be edited")

  if (typeof patch.title === "string" && patch.title.trim()) doc.title = patch.title.trim().slice(0, 160)
  if (patch.categoryId) {
    const cat = await ExpenseCategoryModel.findOne({ id: patch.categoryId }).lean<ExpenseCategory | null>()
    if (cat) {
      doc.categoryId = cat.id
      doc.categoryName = cat.name
    }
  }
  const amount = parseAmount(patch.amount)
  if (amount !== undefined) doc.amount = amount
  if (typeof patch.expenseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(patch.expenseDate.slice(0, 10))) {
    doc.expenseDate = patch.expenseDate.slice(0, 10)
  }
  if (typeof patch.submittedBy === "string" && patch.submittedBy.trim()) {
    doc.submittedBy = patch.submittedBy.trim().slice(0, 80)
  }
  if (PAYMENT_METHODS.includes(patch.paymentMethod as PaymentMethod)) {
    doc.paymentMethod = patch.paymentMethod as PaymentMethod
  }
  if (typeof patch.description === "string") doc.description = patch.description.trim().slice(0, 1000)
  if (typeof patch.vendor === "string") doc.vendor = patch.vendor.trim().slice(0, 120)
  if (typeof patch.notes === "string") doc.notes = patch.notes.trim().slice(0, 1000)
  if (patch.vehicleLeadId === null) {
    doc.vehicleLeadId = undefined
    doc.vehicleLabel = undefined
  } else if (typeof patch.vehicleLeadId === "string" && patch.vehicleLeadId) {
    const lead = await LeadModel.findOne({ id: patch.vehicleLeadId }).lean<Lead | null>()
    if (lead) {
      doc.vehicleLeadId = lead.id
      doc.vehicleLabel = vehicleLabelFromLead(lead)
    }
  }

  doc.updatedAt = nowIso()
  await doc.save()
  await writeFinanceAudit("expense_edited", "expense", id, actor, doc.expenseId)
  return doc.toObject()
}

export async function setExpenseReceipt(id: string, receipt: ExpenseReceipt, actor = "admin") {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  doc.receipt = receipt
  doc.updatedAt = nowIso()
  await doc.save()
  await writeFinanceAudit("expense_receipt_uploaded", "expense", id, actor, receipt.fileName)
  return doc.toObject()
}

export async function approveExpense(id: string, actor = "admin") {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  if (doc.status !== "pending") throw new Error("Only pending expenses can be approved")
  const ts = nowIso()
  doc.status = "approved"
  doc.approvedBy = actor
  doc.approvedAt = ts
  doc.rejectReason = undefined
  doc.rejectedBy = undefined
  doc.rejectedAt = undefined
  doc.updatedAt = ts
  await doc.save()
  await writeFinanceAudit("expense_approved", "expense", id, actor, doc.expenseId)
  return doc.toObject()
}

export async function rejectExpense(id: string, reason: string, actor = "admin") {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  if (doc.status !== "pending" && doc.status !== "approved") {
    throw new Error("Only pending or approved expenses can be rejected")
  }
  const ts = nowIso()
  doc.status = "rejected"
  doc.rejectReason = String(reason || "").trim().slice(0, 500) || "Rejected"
  doc.rejectedBy = actor
  doc.rejectedAt = ts
  doc.updatedAt = ts
  await doc.save()
  await writeFinanceAudit("expense_rejected", "expense", id, actor, `${doc.expenseId}: ${doc.rejectReason}`)
  return doc.toObject()
}

export async function markExpensePaid(id: string, actor = "admin") {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  if (doc.status !== "approved") throw new Error("Only approved expenses can be marked paid")
  const ts = nowIso()
  doc.status = "paid"
  doc.paidBy = actor
  doc.paidAt = ts
  doc.updatedAt = ts
  await doc.save()
  await writeFinanceAudit("expense_marked_paid", "expense", id, actor, doc.expenseId)
  return doc.toObject()
}

export async function archiveExpense(id: string, actor = "admin") {
  const doc = await ExpenseModel.findOne({ id, archived: { $ne: true } })
  if (!doc) return null
  if (doc.status === "paid") throw new Error("Paid expenses cannot be deleted — archive is blocked for paid records")
  doc.archived = true
  doc.updatedAt = nowIso()
  await doc.save()
  await writeFinanceAudit("expense_archived", "expense", id, actor, doc.expenseId)
  return { ok: true }
}

/* -------------------------------------------------------------------------- */
/* Staff / vehicle aggregates                                                 */
/* -------------------------------------------------------------------------- */

export async function staffExpenseMonitor() {
  const rows = await ExpenseModel.find({ archived: { $ne: true } }).lean<Expense[]>()
  const map = new Map<
    string,
    {
      employee: string
      count: number
      total: number
      approved: number
      pending: number
      rejected: number
      paid: number
    }
  >()
  for (const e of rows) {
    const key = e.submittedBy || "Unknown"
    const cur = map.get(key) || {
      employee: key,
      count: 0,
      total: 0,
      approved: 0,
      pending: 0,
      rejected: 0,
      paid: 0,
    }
    cur.count += 1
    cur.total += e.amount
    if (e.status === "approved") cur.approved += e.amount
    if (e.status === "pending") cur.pending += e.amount
    if (e.status === "rejected") cur.rejected += e.amount
    if (e.status === "paid") cur.paid += e.amount
    map.set(key, cur)
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      reimbursementStatus:
        r.approved > 0 ? "Awaiting reimbursement" : r.paid > 0 && r.pending === 0 ? "Settled" : "—",
    }))
    .sort((a, b) => b.total - a.total)
}

export async function vehicleExpenseMonitor() {
  const rows = await ExpenseModel.find({
    archived: { $ne: true },
    vehicleLeadId: { $exists: true, $ne: "" },
  }).lean<Expense[]>()
  const map = new Map<
    string,
    {
      vehicleLeadId: string
      vehicleLabel: string
      count: number
      total: number
      fuel: number
      maintenance: number
      repairs: number
    }
  >()
  for (const e of rows) {
    const id = e.vehicleLeadId!
    const cur = map.get(id) || {
      vehicleLeadId: id,
      vehicleLabel: e.vehicleLabel || id,
      count: 0,
      total: 0,
      fuel: 0,
      maintenance: 0,
      repairs: 0,
    }
    cur.count += 1
    cur.total += e.amount
    const cat = e.categoryName.toLowerCase()
    if (cat.includes("fuel")) cur.fuel += e.amount
    else if (cat.includes("maintenance")) cur.maintenance += e.amount
    else if (cat.includes("repair")) cur.repairs += e.amount
    map.set(id, cur)
  }
  return [...map.values()].sort((a, b) => b.total - a.total)
}

/* -------------------------------------------------------------------------- */
/* Financial overview                                                         */
/* -------------------------------------------------------------------------- */

export type DateRange = { from?: string; to?: string }

function monthKeys(from: string, to: string) {
  const keys: string[] = []
  const start = new Date(`${from.slice(0, 7)}-01T00:00:00`)
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00`)
  const cur = new Date(start)
  while (cur <= end) {
    keys.push(cur.toISOString().slice(0, 7))
    cur.setMonth(cur.getMonth() + 1)
  }
  return keys
}

export function resolveDatePreset(preset?: string, from?: string, to?: string): { from: string; to: string } {
  const today = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  if (from && to) return { from: from.slice(0, 10), to: to.slice(0, 10) }
  const end = iso(today)
  if (preset === "today") return { from: end, to: end }
  if (preset === "week") {
    const d = new Date(today)
    d.setDate(d.getDate() - 6)
    return { from: iso(d), to: end }
  }
  if (preset === "year") {
    return { from: `${today.getFullYear()}-01-01`, to: end }
  }
  // default this month
  const start = new Date(today.getFullYear(), today.getMonth(), 1)
  return { from: iso(start), to: end }
}

function leadCollected(lead: Lead) {
  const paid = Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid"
  const amount = typeof lead.invoiceAmount === "number" ? lead.invoiceAmount : 0
  const partial = typeof (lead as Lead & { amountPaid?: number }).amountPaid === "number"
    ? (lead as Lead & { amountPaid?: number }).amountPaid!
    : undefined
  if (paid) return amount
  if (partial !== undefined) return Math.min(amount, Math.max(0, partial))
  return 0
}

function leadOutstanding(lead: Lead) {
  const amount = typeof lead.invoiceAmount === "number" ? lead.invoiceAmount : 0
  if (amount <= 0) return 0
  const collected = leadCollected(lead)
  return Math.max(0, amount - collected)
}

function leadRevenueRecognized(lead: Lead, range: { from: string; to: string }) {
  // Cash-ish recognition: count invoice amount when paid in range, else partials on update date
  const paid = Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid"
  const amount = typeof lead.invoiceAmount === "number" ? lead.invoiceAmount : 0
  if (paid) {
    const when = (lead.paidAt || lead.updatedAt || "").slice(0, 10)
    return inRange(when, range.from, range.to) ? amount : 0
  }
  return 0
}

export async function financialOverview(range: { from: string; to: string }) {
  const [leads, expenses] = await Promise.all([
    LeadModel.find({ status: { $ne: "chatting" } }).lean<Lead[]>(),
    ExpenseModel.find({ archived: { $ne: true } }).lean<Expense[]>(),
  ])

  const jobs = leads
  const expensesInRange = expenses.filter((e) => inRange(e.expenseDate, range.from, range.to))
  const cashExpenses = expensesInRange
    .filter((e) => e.status === "paid" || e.status === "approved")
    .reduce((s, e) => s + e.amount, 0)
  const allExpensesAmount = expensesInRange
    .filter((e) => e.status !== "rejected")
    .reduce((s, e) => s + e.amount, 0)

  let totalCollected = 0
  let outstanding = 0
  let recognizedRevenue = 0
  for (const lead of jobs) {
    const collected = leadCollected(lead)
    const whenPaid = (lead.paidAt || lead.updatedAt || "").slice(0, 10)
    if (collected > 0 && (Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid")) {
      if (inRange(whenPaid, range.from, range.to)) totalCollected += collected
    } else if (collected > 0 && inRange(lead.updatedAt, range.from, range.to)) {
      totalCollected += collected
    }
    // Outstanding is current snapshot (not filtered by range) for operational clarity
    outstanding += leadOutstanding(lead)
    recognizedRevenue += leadRevenueRecognized(lead, range)
  }

  // For range-filtered outstanding: invoices due/unpaid that were created or updated in range
  const outstandingInRange = jobs
    .filter((l) => {
      const due = leadOutstanding(l)
      if (due <= 0) return false
      return inRange(l.updatedAt, range.from, range.to) || inRange(l.createdAt, range.from, range.to)
    })
    .reduce((s, l) => s + leadOutstanding(l), 0)

  const netCash = totalCollected - cashExpenses
  const profitLoss = recognizedRevenue - allExpensesAmount

  const months = monthKeys(range.from, range.to)
  const incomeVsExpenses = months.map((m) => {
    const income = jobs.reduce((s, l) => {
      const paid = Boolean(l.paymentConfirmed) || l.workshopStage === "paid"
      if (!paid) return s
      const when = (l.paidAt || l.updatedAt || "").slice(0, 7)
      return when === m ? s + (l.invoiceAmount || 0) : s
    }, 0)
    const exp = expenses
      .filter((e) => e.expenseDate.slice(0, 7) === m && e.status !== "rejected")
      .reduce((s, e) => s + e.amount, 0)
    return { month: m, income, expenses: exp, profit: income - exp }
  })

  const byCategoryMap = new Map<string, number>()
  for (const e of expensesInRange.filter((x) => x.status !== "rejected")) {
    byCategoryMap.set(e.categoryName, (byCategoryMap.get(e.categoryName) || 0) + e.amount)
  }
  const expensesByCategory = [...byCategoryMap.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)

  const collectionTrend = months.map((m) => {
    const collected = jobs.reduce((s, l) => {
      const paid = Boolean(l.paymentConfirmed) || l.workshopStage === "paid"
      if (!paid) return s
      const when = (l.paidAt || l.updatedAt || "").slice(0, 7)
      return when === m ? s + (l.invoiceAmount || 0) : s
    }, 0)
    return { month: m, collected }
  })

  const cashFlow = months.map((m) => {
    const inflow = jobs.reduce((s, l) => {
      const paid = Boolean(l.paymentConfirmed) || l.workshopStage === "paid"
      if (!paid) return s
      const when = (l.paidAt || l.updatedAt || "").slice(0, 7)
      return when === m ? s + (l.invoiceAmount || 0) : s
    }, 0)
    const outflow = expenses
      .filter((e) => e.expenseDate.slice(0, 7) === m && (e.status === "paid" || e.status === "approved"))
      .reduce((s, e) => s + e.amount, 0)
    return { month: m, inflow, outflow, net: inflow - outflow }
  })

  return {
    range,
    cards: {
      totalRevenue: recognizedRevenue,
      totalCollected,
      outstandingPayments: outstanding,
      outstandingInRange,
      totalExpenses: allExpensesAmount,
      netCashPosition: netCash,
      netProfitLoss: profitLoss,
    },
    charts: {
      incomeVsExpenses,
      profitLoss: incomeVsExpenses.map((x) => ({ month: x.month, profit: x.profit })),
      expensesByCategory,
      collectionTrend,
      cashFlow,
    },
  }
}

export async function listFinanceAudit(limit = 100) {
  return FinanceAuditModel.find()
    .sort({ createdAt: -1 })
    .limit(Math.min(300, Math.max(1, limit)))
    .lean<FinanceAudit[]>()
}

/* -------------------------------------------------------------------------- */
/* Receipt local upload                                                       */
/* -------------------------------------------------------------------------- */

export function saveExpenseReceiptLocal(file: Express.Multer.File, expenseId: string): ExpenseReceipt {
  const dir = path.join(UPLOADS_DIR, "expenses")
  fs.mkdirSync(dir, { recursive: true })
  const safe = expenseId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "exp"
  const ext = path.extname(file.originalname || "").toLowerCase() || (file.mimetype === "application/pdf" ? ".pdf" : ".jpg")
  const filename = `${safe}-${Date.now().toString(36)}${ext}`
  fs.writeFileSync(path.join(dir, filename), file.buffer)
  const url = `/uploads/expenses/${filename}`
  return {
    publicId: `local/uploads/expenses/${filename}`,
    url,
    thumbUrl: file.mimetype.startsWith("image/") ? url : undefined,
    fileName: file.originalname || filename,
    mimeType: file.mimetype,
    uploadedAt: nowIso(),
  }
}

export async function uploadExpenseReceiptCloudinary(
  file: Express.Multer.File,
  expenseId: string
): Promise<ExpenseReceipt | null> {
  try {
    const { v2: cloudinary } = await import("cloudinary")
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim()
    const apiKey = process.env.CLOUDINARY_API_KEY?.trim()
    const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim()
    if (!cloudName || !apiKey || !apiSecret) return null
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
    const b64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`
    const resourceType = file.mimetype === "application/pdf" ? "raw" : "image"
    const result = await cloudinary.uploader.upload(b64, {
      folder: `colmadauto/expenses/${expenseId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)}`,
      resource_type: resourceType,
    })
    return {
      publicId: result.public_id,
      url: result.secure_url,
      thumbUrl: resourceType === "image" ? result.secure_url : undefined,
      fileName: file.originalname || result.original_filename || "receipt",
      mimeType: file.mimetype,
      uploadedAt: nowIso(),
    }
  } catch (err) {
    console.error("[expense receipt cloudinary]", err)
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* CSV / PDF export helpers                                                   */
/* -------------------------------------------------------------------------- */

export function expensesToCsv(rows: Expense[]) {
  const header = [
    "Expense ID",
    "Title",
    "Category",
    "Submitted By",
    "Amount",
    "Currency",
    "Date",
    "Payment Method",
    "Status",
    "Vendor",
    "Vehicle",
  ]
  const lines = [header.join(",")]
  for (const e of rows) {
    const cells = [
      e.expenseId,
      e.title,
      e.categoryName,
      e.submittedBy,
      String(e.amount),
      e.currency,
      e.expenseDate,
      e.paymentMethod,
      e.status,
      e.vendor,
      e.vehicleLabel || "",
    ].map((c) => `"${String(c).replace(/"/g, '""')}"`)
    lines.push(cells.join(","))
  }
  return lines.join("\n")
}

export async function renderExpensesPdf(rows: Expense[], title = "Expense Report"): Promise<Buffer> {
  const doc = await createPdfDocument({ size: "A4", margin: 40 })
  return new Promise((resolve, reject) => {
    try {
      const chunks: Buffer[] = []
      doc.on("data", (c: Buffer) => chunks.push(c))
      doc.on("end", () => resolve(Buffer.concat(chunks)))
      doc.on("error", reject)

      doc.fillColor("#010180").font("Helvetica-Bold").fontSize(16).text("Colmad Auto")
      doc.fillColor("#0f172a").fontSize(12).text(title)
      doc.fillColor("#64748b").font("Helvetica").fontSize(9).text(`Generated ${new Date().toLocaleString("en-ZA")}`)
      doc.moveDown()

      for (const e of rows.slice(0, 40)) {
        doc
          .fillColor("#0f172a")
          .font("Helvetica-Bold")
          .fontSize(10)
          .text(`${e.expenseId} · ${e.title}`)
        doc
          .font("Helvetica")
          .fillColor("#64748b")
          .fontSize(9)
          .text(
            `${e.categoryName} · ${e.submittedBy} · ${e.expenseDate} · ${e.status} · ZAR ${e.amount.toFixed(2)}`
          )
        doc.moveDown(0.4)
      }
      if (rows.length > 40) {
        doc.fillColor("#64748b").text(`…and ${rows.length - 40} more rows`)
      }
      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}
