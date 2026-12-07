import { connectDb } from "./db.js"
import {
  GalleryModel,
  LeadModel,
  SiteModel,
  type ChatMessage,
  type GalleryImage,
  type JobPhoto,
  type Lead,
  type LeadStatus,
  type RepairItem,
  type WorkshopStage,
} from "./models.js"
import { mergeSite, type SiteContent } from "./site-defaults.js"

export type { ChatMessage, GalleryImage, JobPhoto, Lead, LeadStatus, RepairItem, WorkshopStage, SiteContent }

function normalizeRepairs(raw: unknown): RepairItem[] {
  if (!Array.isArray(raw)) return []
  const out: RepairItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const text = typeof (item as RepairItem).text === "string" ? (item as RepairItem).text.trim().slice(0, 300) : ""
    if (!text) continue
    const id =
      typeof (item as RepairItem).id === "string" && (item as RepairItem).id
        ? (item as RepairItem).id
        : `r-${Math.random().toString(36).slice(2, 9)}`
    out.push({ id, text, done: Boolean((item as RepairItem).done) })
  }
  return out.slice(0, 40)
}

/** Stage-aware progress so customers always see a meaningful bar */
export function effectiveProgress(lead: Pick<Lead, "workshopStage" | "progressPercent" | "paymentConfirmed">): number {
  const stage = lead.workshopStage ?? "received"
  if (lead.paymentConfirmed || stage === "paid") return 100
  const raw = Math.max(0, Math.min(100, Number(lead.progressPercent ?? 0)))
  if (stage === "ready") return Math.max(raw, 100)
  if (stage === "in_progress") return Math.max(raw, 45)
  if (raw > 0) return raw
  return 15
}

function makeInvoiceNumber(id: string) {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const tail = id.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase() || "JOB"
  return `INV-${y}${m}${day}-${tail}`
}

function normalize(raw: Partial<Lead> & { id: string }): Lead {
  const stage = raw.workshopStage ?? "received"
  const paid = Boolean(raw.paymentConfirmed) || stage === "paid"
  return {
    id: raw.id,
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    status: raw.status ?? "chatting",
    handedOverAt: raw.handedOverAt,
    incomplete: raw.incomplete,
    customer: raw.customer ?? {},
    vehicle: raw.vehicle ?? {},
    issue: raw.issue,
    urgency: raw.urgency,
    fixNotes: raw.fixNotes ?? "",
    repairs: normalizeRepairs(raw.repairs),
    transcript: Array.isArray(raw.transcript) ? [...raw.transcript] : [],
    meta: { pending: raw.meta?.pending, skipped: [...(raw.meta?.skipped ?? [])] },
    progressPercent: Math.max(0, Math.min(100, Number(raw.progressPercent ?? 0))),
    workshopStage: paid ? "paid" : stage,
    staffNotes: raw.staffNotes ?? "",
    photos: Array.isArray(raw.photos) ? [...raw.photos] : [],
    receivedAt: raw.receivedAt || raw.handedOverAt || raw.createdAt,
    collectedAt: raw.collectedAt,
    paymentConfirmed: paid,
    paidAt: raw.paidAt,
    invoiceNumber: raw.invoiceNumber,
    invoiceAmount: typeof raw.invoiceAmount === "number" ? raw.invoiceAmount : undefined,
    invoiceCurrency: raw.invoiceCurrency ?? "ZAR",
    invoiceDescription: raw.invoiceDescription ?? "",
    dueDate: raw.dueDate,
    paymentMethod: raw.paymentMethod,
    amountPaid: typeof raw.amountPaid === "number" ? raw.amountPaid : undefined,
  }
}

function newJobId() {
  return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Public website booking form → admin Contact */
export async function createBooking(input: {
  customer: { name: string; phone: string; email?: string }
  vehicle?: { make?: string; model?: string; year?: string }
  service?: string
  message?: string
}): Promise<Lead> {
  await connectDb()
  const now = new Date().toISOString()
  const service = input.service?.trim() || ""
  const message = input.message?.trim() || ""
  const issueParts = [service ? `Booking: ${service}` : "Website booking", message].filter(Boolean)
  const issue = issueParts.join(" — ")
  const summary = [
    "Website booking form submitted.",
    service ? `Service: ${service}` : null,
    message ? `Message: ${message}` : null,
    input.customer.email ? `Email: ${input.customer.email}` : null,
  ]
    .filter(Boolean)
    .join("\n")

  const lead = normalize({
    id: newJobId(),
    createdAt: now,
    updatedAt: now,
    status: "new",
    handedOverAt: now,
    customer: {
      name: input.customer.name.trim(),
      phone: input.customer.phone.trim(),
      email: input.customer.email?.trim() || undefined,
      preferredContact: "Phone",
    },
    vehicle: {
      make: input.vehicle?.make?.trim() || undefined,
      model: input.vehicle?.model?.trim() || undefined,
      year: input.vehicle?.year?.trim() || undefined,
    },
    issue,
    fixNotes: "",
    repairs: service ? [{ id: `r-${Date.now().toString(36)}`, text: service, done: false }] : [],
    transcript: [
      { role: "user", content: summary },
      { role: "assistant", content: "Thanks — your booking request was sent to the Colmad Auto team." },
    ],
    meta: { skipped: [] },
    progressPercent: 10,
    workshopStage: "received",
    staffNotes: service ? `Requested service: ${service}` : "",
    photos: [],
    receivedAt: now,
    paymentConfirmed: false,
    invoiceCurrency: "ZAR",
  })
  await LeadModel.create(lead)
  return lead
}

/** Admin CMS: create a customer job so they can check status by phone */
export async function createCustomer(input: {
  customer: { name?: string; phone?: string; email?: string }
  vehicle: { make?: string; model?: string; year?: string; plate?: string; mileage?: string }
  issue?: string
  fixNotes?: string
  repairs?: RepairItem[]
  workshopStage?: WorkshopStage
  progressPercent?: number
}): Promise<Lead> {
  await connectDb()
  const now = new Date().toISOString()
  const stage = input.workshopStage ?? "received"
  const lead = normalize({
    id: newJobId(),
    createdAt: now,
    updatedAt: now,
    status: stage === "ready" || stage === "paid" ? "closed" : stage === "in_progress" ? "contacted" : "new",
    handedOverAt: now,
    customer: {
      name: input.customer.name?.trim() || undefined,
      phone: input.customer.phone?.trim() || undefined,
      email: input.customer.email?.trim() || undefined,
    },
    vehicle: {
      make: input.vehicle.make?.trim() || undefined,
      model: input.vehicle.model?.trim() || undefined,
      year: input.vehicle.year?.trim() || undefined,
      plate: input.vehicle.plate?.trim() || undefined,
      mileage: input.vehicle.mileage?.trim() || undefined,
    },
    issue: input.issue?.trim() || undefined,
    fixNotes: input.fixNotes?.trim() || "",
    repairs: input.repairs ?? [],
    transcript: [],
    meta: { skipped: [] },
    progressPercent: typeof input.progressPercent === "number" ? input.progressPercent : stage === "in_progress" ? 45 : 15,
    workshopStage: stage,
    staffNotes: "",
    photos: [],
    receivedAt: now,
    collectedAt: stage === "ready" || stage === "paid" ? now : undefined,
    paymentConfirmed: stage === "paid",
    paidAt: stage === "paid" ? now : undefined,
    invoiceCurrency: "ZAR",
  })
  await LeadModel.create(lead)
  return lead
}

export async function getOrCreateLead(id: string): Promise<Lead> {
  await connectDb()
  let doc = await LeadModel.findOne({ id }).lean()
  if (!doc) {
    const now = new Date().toISOString()
    const created = await LeadModel.create({
      id,
      createdAt: now,
      updatedAt: now,
      status: "chatting",
      customer: {},
      vehicle: {},
      transcript: [],
      meta: { skipped: [] },
      progressPercent: 0,
      workshopStage: "received",
      staffNotes: "",
      photos: [],
      paymentConfirmed: false,
      invoiceCurrency: "ZAR",
    })
    doc = created.toObject()
  }
  return normalize(doc)
}

export async function saveLead(lead: Lead): Promise<Lead> {
  await connectDb()
  const next = normalize({ ...lead, updatedAt: new Date().toISOString() })
  await LeadModel.findOneAndUpdate({ id: next.id }, { $set: next }, { upsert: true, new: true })
  return next
}

export async function listLeads(): Promise<Lead[]> {
  await connectDb()
  const docs = await LeadModel.find().sort({ updatedAt: -1 }).lean()
  return docs.map((d) => normalize(d))
}

export async function getLead(id: string): Promise<Lead | null> {
  await connectDb()
  const doc = await LeadModel.findOne({ id }).lean()
  return doc ? normalize(doc) : null
}

export async function deleteLead(id: string): Promise<boolean> {
  await connectDb()
  const res = await LeadModel.deleteOne({ id })
  return res.deletedCount > 0
}

export async function findLeadByPhone(phone: string): Promise<Lead | null> {
  await connectDb()
  const digits = phone.replace(/\D/g, "")
  if (digits.length < 9) return null
  const tail = digits.slice(-9)
  const docs = await LeadModel.find({ status: { $ne: "chatting" } })
    .sort({ updatedAt: -1 })
    .lean()
  const hit = docs.find((l) => (l.customer?.phone ?? "").replace(/\D/g, "").slice(-9) === tail)
  return hit ? normalize(hit) : null
}

export async function setStatus(id: string, status: LeadStatus): Promise<Lead | null> {
  await connectDb()
  const doc = await LeadModel.findOne({ id }).lean()
  if (!doc) return null
  const patch: Partial<Lead> = { status, updatedAt: new Date().toISOString() }
  if (status === "new") {
    patch.workshopStage = "received"
    patch.progressPercent = Math.max(doc.progressPercent ?? 0, 10)
    patch.paymentConfirmed = false
    patch.receivedAt = doc.receivedAt || doc.handedOverAt || new Date().toISOString()
  } else if (status === "contacted") {
    patch.workshopStage = "in_progress"
    patch.progressPercent = Math.max(doc.progressPercent ?? 0, 40)
    patch.paymentConfirmed = false
    patch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt
  } else if (status === "closed") {
    patch.workshopStage = doc.paymentConfirmed ? "paid" : "ready"
    patch.progressPercent = 100
    patch.collectedAt = doc.collectedAt || new Date().toISOString()
    patch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt
  }
  const next = normalize({ ...doc, ...patch })
  await LeadModel.updateOne({ id }, { $set: next })
  return next
}

export async function updateJob(
  id: string,
  patch: {
    workshopStage?: WorkshopStage
    progressPercent?: number
    staffNotes?: string
    fixNotes?: string
    issue?: string
    repairs?: RepairItem[]
    status?: LeadStatus
    invoiceAmount?: number
    invoiceDescription?: string
    paymentConfirmed?: boolean
    dueDate?: string
    paymentMethod?: string
    amountPaid?: number
    customer?: Lead["customer"]
    vehicle?: Lead["vehicle"]
  }
): Promise<Lead | null> {
  await connectDb()
  const doc = await LeadModel.findOne({ id }).lean()
  if (!doc) return null

  const nextPatch: Partial<Lead> = { updatedAt: new Date().toISOString() }
  if (patch.staffNotes !== undefined) nextPatch.staffNotes = patch.staffNotes
  if (patch.fixNotes !== undefined) nextPatch.fixNotes = patch.fixNotes.slice(0, 2000)
  if (patch.issue !== undefined) nextPatch.issue = patch.issue.slice(0, 2000)
  if (patch.repairs !== undefined) nextPatch.repairs = normalizeRepairs(patch.repairs)
  if (patch.customer) {
    nextPatch.customer = {
      ...doc.customer,
      ...Object.fromEntries(
        Object.entries(patch.customer).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
      ),
    }
  }
  if (patch.vehicle) {
    nextPatch.vehicle = {
      ...doc.vehicle,
      ...Object.fromEntries(
        Object.entries(patch.vehicle).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
      ),
    }
  }
  if (patch.invoiceDescription !== undefined) nextPatch.invoiceDescription = patch.invoiceDescription.slice(0, 500)
  if (typeof patch.invoiceAmount === "number" && Number.isFinite(patch.invoiceAmount)) {
    nextPatch.invoiceAmount = Math.max(0, Math.round(patch.invoiceAmount * 100) / 100)
  }
  if (typeof patch.dueDate === "string") {
    nextPatch.dueDate = patch.dueDate.trim().slice(0, 10)
  }
  if (typeof patch.paymentMethod === "string") {
    nextPatch.paymentMethod = patch.paymentMethod.trim().slice(0, 40)
  }
  if (typeof patch.amountPaid === "number" && Number.isFinite(patch.amountPaid)) {
    nextPatch.amountPaid = Math.max(0, Math.round(patch.amountPaid * 100) / 100)
  }
  if (patch.progressPercent !== undefined) {
    nextPatch.progressPercent = Math.max(0, Math.min(100, Math.round(patch.progressPercent)))
  }
  if (patch.workshopStage) {
    nextPatch.workshopStage = patch.workshopStage
    if (patch.workshopStage === "received") {
      nextPatch.status = "new"
      nextPatch.paymentConfirmed = false
      nextPatch.progressPercent = nextPatch.progressPercent ?? Math.max(doc.progressPercent ?? 0, 10)
      nextPatch.receivedAt = doc.receivedAt || doc.handedOverAt || new Date().toISOString()
    }
    if (patch.workshopStage === "in_progress") {
      nextPatch.status = "contacted"
      nextPatch.paymentConfirmed = false
      nextPatch.progressPercent = nextPatch.progressPercent ?? Math.max(doc.progressPercent ?? 0, 45)
      nextPatch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt || new Date().toISOString()
    }
    if (patch.workshopStage === "ready") {
      nextPatch.status = "closed"
      nextPatch.paymentConfirmed = false
      nextPatch.progressPercent = 100
      nextPatch.collectedAt = doc.collectedAt || new Date().toISOString()
      nextPatch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt
    }
    if (patch.workshopStage === "paid") {
      nextPatch.status = "closed"
      nextPatch.paymentConfirmed = true
      nextPatch.progressPercent = 100
      nextPatch.paidAt = doc.paidAt ?? new Date().toISOString()
      nextPatch.collectedAt = doc.collectedAt || nextPatch.paidAt
      nextPatch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt
      nextPatch.invoiceNumber = doc.invoiceNumber || makeInvoiceNumber(id)
      if (nextPatch.invoiceAmount === undefined && doc.invoiceAmount === undefined) {
        nextPatch.invoiceAmount = 0
      }
    }
  }
  if (patch.paymentConfirmed === true) {
    nextPatch.workshopStage = "paid"
    nextPatch.status = "closed"
    nextPatch.paymentConfirmed = true
    nextPatch.progressPercent = 100
    nextPatch.paidAt = doc.paidAt ?? new Date().toISOString()
    nextPatch.collectedAt = doc.collectedAt || nextPatch.paidAt
    nextPatch.receivedAt = doc.receivedAt || doc.handedOverAt || doc.createdAt
    nextPatch.invoiceNumber = doc.invoiceNumber || makeInvoiceNumber(id)
  }
  if (patch.paymentConfirmed === false && patch.workshopStage !== "paid") {
    nextPatch.paymentConfirmed = false
  }
  if (patch.status) nextPatch.status = patch.status

  const next = normalize({ ...doc, ...nextPatch })
  await LeadModel.updateOne({ id }, { $set: next })
  return next
}

export async function addJobPhoto(id: string, photo: JobPhoto): Promise<Lead | null> {
  await connectDb()
  const doc = await LeadModel.findOne({ id }).lean()
  if (!doc) return null
  const photos = [...(doc.photos ?? []), photo]
  const next = normalize({ ...doc, photos, updatedAt: new Date().toISOString() })
  await LeadModel.updateOne({ id }, { $set: next })
  return next
}

export async function removeJobPhoto(id: string, publicId: string): Promise<Lead | null> {
  await connectDb()
  const doc = await LeadModel.findOne({ id }).lean()
  if (!doc) return null
  const photos = (doc.photos ?? []).filter((p) => p.publicId !== publicId)
  const next = normalize({ ...doc, photos, updatedAt: new Date().toISOString() })
  await LeadModel.updateOne({ id }, { $set: next })
  return next
}

export async function ensureLocalGallerySeeded(): Promise<number> {
  await connectDb()
  const { buildLocalGallerySeeds } = await import("./local-gallery.js")
  const seeds = buildLocalGallerySeeds()
  let inserted = 0
  for (const item of seeds) {
    const res = await GalleryModel.updateOne(
      { publicId: item.publicId },
      { $setOnInsert: item },
      { upsert: true }
    )
    if (res.upsertedCount) inserted++
  }
  return inserted
}

export async function listGallery(): Promise<GalleryImage[]> {
  await connectDb()
  // First load: register the existing /public/gallery workshop photos into Mongo
  // so admin + public API show the same set the website already displays.
  const count = await GalleryModel.countDocuments()
  if (count === 0) {
    await ensureLocalGallerySeeded()
  }
  return (await GalleryModel.find().sort({ order: 1, createdAt: -1 }).lean()) as GalleryImage[]
}

export async function addGalleryImage(input: {
  publicId: string
  url: string
  thumbUrl: string
  alt: string
}): Promise<GalleryImage> {
  await connectDb()
  const count = await GalleryModel.countDocuments()
  const doc = await GalleryModel.create({
    ...input,
    order: count,
    createdAt: new Date().toISOString(),
  })
  return doc.toObject() as GalleryImage
}

export async function deleteGalleryImage(publicId: string): Promise<boolean> {
  await connectDb()
  const res = await GalleryModel.deleteOne({ publicId })
  return res.deletedCount > 0
}

export async function getSiteContent(): Promise<SiteContent> {
  await connectDb()
  const doc = await SiteModel.findOne({ id: "main" }).lean()
  return mergeSite(doc as Partial<SiteContent> | null)
}

export async function saveSiteContent(patch: Partial<SiteContent>): Promise<SiteContent> {
  await connectDb()
  const current = await getSiteContent()
  const next = mergeSite({
    ...current,
    ...patch,
    hero: { ...current.hero, ...(patch.hero ?? {}) },
    homeServices: {
      ...current.homeServices,
      ...(patch.homeServices ?? {}),
      cards: Array.isArray(patch.homeServices?.cards)
        ? patch.homeServices.cards
        : current.homeServices.cards,
    },
    about: { ...current.about, ...(patch.about ?? {}) },
    testimonials: {
      ...current.testimonials,
      ...(patch.testimonials ?? {}),
      items: Array.isArray(patch.testimonials?.items)
        ? patch.testimonials.items
        : current.testimonials.items,
    },
    cta: { ...current.cta, ...(patch.cta ?? {}) },
    faq: {
      ...current.faq,
      ...(patch.faq ?? {}),
      items: Array.isArray(patch.faq?.items) ? patch.faq.items : current.faq.items,
    },
    servicesPage: { ...current.servicesPage, ...(patch.servicesPage ?? {}) },
    contactPage: { ...current.contactPage, ...(patch.contactPage ?? {}) },
    statusPage: { ...current.statusPage, ...(patch.statusPage ?? {}) },
    contactDetails: { ...current.contactDetails, ...(patch.contactDetails ?? {}) },
    updatedAt: new Date().toISOString(),
    id: "main",
  })
  await SiteModel.findOneAndUpdate({ id: "main" }, { $set: next }, { upsert: true })
  return next
}
