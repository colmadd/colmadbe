import crypto from "node:crypto"
import dns from "node:dns"
import fs from "node:fs"
import path from "node:path"
import express, { type NextFunction, type Request, type Response } from "express"
import multer from "multer"

import { activeProvider, runAgent } from "./agent.js"
import {
  cloudinaryReady,
  destroyCloudinaryImage,
  uploadGalleryImage,
  uploadJobImage,
  uploadSiteImage,
} from "./cloudinary.js"
import { connectDb, dbErrorMessage } from "./db.js"
import { notifyTeam } from "./notify.js"
import {
  approveExpense,
  archiveExpense,
  createCategory,
  createExpense,
  ensureDefaultCategories,
  expenseSummary,
  expensesToCsv,
  financialOverview,
  getExpense,
  listCategories,
  listExpenses,
  listFinanceAudit,
  markExpensePaid,
  PAYMENT_METHODS,
  rejectExpense,
  renderExpensesPdf,
  resolveDatePreset,
  saveExpenseReceiptLocal,
  setExpenseReceipt,
  staffExpenseMonitor,
  updateCategory,
  updateExpense,
  uploadExpenseReceiptCloudinary,
  vehicleExpenseMonitor,
  type ExpenseStatus,
  type PaymentMethod,
} from "./finance.js"
import { renderInvoicePdf } from "./invoice.js"
import { isLocalGalleryId } from "./local-gallery.js"
import {
  addGalleryImage,
  addJobPhoto,
  createBooking,
  createCustomer,
  deleteGalleryImage,
  deleteLead,
  effectiveProgress,
  ensureLocalGallerySeeded,
  findLeadByPhone,
  getLead,
  getOrCreateLead,
  getSiteContent,
  listGallery,
  listLeads,
  removeJobPhoto,
  saveLead,
  saveSiteContent,
  setStatus,
  updateJob,
  type ChatMessage,
  type LeadStatus,
  type WorkshopStage,
} from "./store.js"
import { PUBLIC_DIR, UPLOADS_DIR, WEB_DIST_DIR, ensureUploadsDir } from "./paths.js"

dns.setDefaultResultOrder("ipv4first")

const app = express()
const PORT = Number(process.env.PORT ?? 3001)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) cb(new Error("Only image uploads are allowed"))
    else cb(null, true)
  },
})

app.disable("x-powered-by")
if (process.env.VERCEL || process.env.TRUST_PROXY) {
  app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1)
}

// Website + admin (local / custom domain / Vercel) call this API cross-origin.
const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  process.env.ADMIN_ORIGIN ||
  [
    "http://localhost:5173",
    "http://localhost:5174",
    "https://www.colmadauto.co.za",
    "https://colmadauto.co.za",
    "https://adminsite.colmadauto.co.za",
    "https://admin-colmad-xi.vercel.app",
  ].join(",")
)
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean)

function originAllowed(origin: string | undefined): origin is string {
  if (!origin) return false
  const normalized = origin.replace(/\/+$/, "")
  if (allowedOrigins.includes(normalized)) return true
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return true
  // Production custom domains (apex, www, adminsite, future subdomains)
  if (/^https:\/\/([a-z0-9-]+\.)?colmadauto\.co\.za$/i.test(normalized)) return true
  // Admin Vercel production + preview URLs (admin-colmad.vercel.app / admin-colmad-*.vercel.app)
  if (/^https:\/\/admin-colmad([a-z0-9-]*?)\.vercel\.app$/i.test(normalized)) return true
  return false
}

app.use((req, res, next) => {
  const origin = req.header("origin")
  if (originAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Vary", "Origin")
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-password, x-admin-passcode")
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
  }
  if (req.method === "OPTIONS") {
    res.status(originAllowed(origin) ? 204 : 403).end()
    return
  }
  next()
})

app.use(express.json({ limit: "50kb" }))

/* Serve website public assets (gallery) + API-local uploads */
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR))
}
ensureUploadsDir()
app.use("/uploads", express.static(UPLOADS_DIR))

app.get("/", (_req, res) => {
  res.json({ ok: true, service: "colmadauto-api" })
})

/* ---------------- tiny in-memory rate limiter ---------------- */
function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, number[]>()
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    const key = req.ip ?? "unknown"
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
    if (recent.length >= max) {
      res.status(429).json({ error: "Too many requests. Please slow down." })
      return
    }
    recent.push(now)
    hits.set(key, recent)
    next()
  }
}

/* ---------------- chat ---------------- */
const SESSION_RE = /^[a-zA-Z0-9-]{8,64}$/

function cleanMessages(input: unknown): ChatMessage[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 40) return null
  const out: ChatMessage[] = []
  for (const m of input) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") return null
    const content = m.content.trim().slice(0, 1000)
    if (!content) continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.content += "\n" + content
    else out.push({ role: m.role, content })
  }
  while (out.length && out[0].role !== "user") out.shift()
  if (!out.length || out[out.length - 1].role !== "user") return null
  return out
}

app.post("/api/chat", rateLimit(30, 60_000), async (req, res) => {
  const { sessionId, messages } = req.body ?? {}
  const history = cleanMessages(messages)
  if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId) || !history) {
    res.status(400).json({ error: "Invalid request" })
    return
  }

  try {
    const lead = await getOrCreateLead(sessionId)
    lead.transcript = history
    const { reply, handedOver, mode } = await runAgent(lead, history)
    lead.transcript = [...history, { role: "assistant", content: reply }]
    await saveLead(lead)
    if (handedOver) void notifyTeam(lead)
    res.json({ reply, handedOver: lead.status !== "chatting", mode })
  } catch (err) {
    console.error("[chat] error:", err)
    res.status(500).json({ error: "Something went wrong. Please try again." })
  }
})

app.get("/api/health", async (_req, res) => {
  let mongo = false
  try {
    await connectDb()
    mongo = true
  } catch {
    mongo = false
  }
  res.json({ ok: true, ai: activeProvider(), mongo, cloudinary: cloudinaryReady() })
})

/* ---------------- public status lookup ---------------- */
app.post("/api/status", rateLimit(10, 60_000), async (req, res) => {
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : ""
  if (phone.replace(/\D/g, "").length < 9) {
    res.status(400).json({ error: "Please enter a valid phone number." })
    return
  }
  try {
    const lead = await findLeadByPhone(phone)
    if (!lead) {
      res.json({ found: false })
      return
    }
    const paid = Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid"
    res.json({
      found: true,
      id: lead.id,
      status: lead.status,
      workshopStage: paid ? "paid" : (lead.workshopStage ?? "received"),
      progressPercent: effectiveProgress(lead),
      paymentConfirmed: paid,
      paidAt: lead.paidAt ?? null,
      invoiceNumber: paid ? (lead.invoiceNumber ?? null) : null,
      // Amount is shown before payment so the client knows what to bring
      invoiceAmount: typeof lead.invoiceAmount === "number" ? lead.invoiceAmount : null,
      invoiceDescription: lead.invoiceDescription?.trim() || "",
      invoiceCurrency: lead.invoiceCurrency ?? "ZAR",
      vehicle: {
        make: lead.vehicle.make ?? "",
        model: lead.vehicle.model ?? "",
        year: lead.vehicle.year ?? "",
        plate: lead.vehicle.plate ?? "",
      },
      issue: lead.issue ?? "",
      fixNotes: lead.fixNotes ?? "",
      repairs: (lead.repairs ?? []).map((r) => ({
        id: r.id,
        text: r.text,
        done: Boolean(r.done),
      })),
      photos: (lead.photos ?? []).map((p) => ({
        url: p.url,
        thumbUrl: p.thumbUrl,
        caption: p.caption ?? "",
      })),
      updatedAt: lead.updatedAt,
    })
  } catch (err) {
    console.error("[status]", err)
    res.status(500).json({ error: "Could not check status right now." })
  }
})

/** Download invoice PDF (only when admin has confirmed payment) */
app.post("/api/status/invoice", rateLimit(8, 60_000), async (req, res) => {
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : ""
  if (phone.replace(/\D/g, "").length < 9) {
    res.status(400).json({ error: "Please enter a valid phone number." })
    return
  }
  try {
    const lead = await findLeadByPhone(phone)
    if (!lead) {
      res.status(404).json({ error: "No job found for that number." })
      return
    }
    if (!lead.paymentConfirmed && lead.workshopStage !== "paid") {
      res.status(403).json({ error: "Invoice is available after payment is confirmed by the workshop." })
      return
    }
    const pdf = await renderInvoicePdf(lead)
    const filename = `${lead.invoiceNumber || "invoice"}.pdf`
    res.setHeader("content-type", "application/pdf")
    res.setHeader("content-disposition", `attachment; filename="${filename}"`)
    res.setHeader("content-length", String(pdf.length))
    res.send(pdf)
  } catch (err) {
    console.error("[invoice]", err)
    res.status(500).json({ error: "Could not prepare invoice." })
  }
})

/* ---------------- public booking form → admin Contact ---------------- */
app.post("/api/book", rateLimit(8, 60_000), async (req, res) => {
  const body = req.body ?? {}
  const name = typeof body.name === "string" ? body.name.trim() : ""
  const phone = typeof body.phone === "string" ? body.phone.trim() : ""
  const email = typeof body.email === "string" ? body.email.trim() : ""
  const service = typeof body.service === "string" ? body.service.trim().slice(0, 120) : ""
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 1000) : ""
  const make = typeof body.make === "string" ? body.make.trim().slice(0, 60) : ""
  const model = typeof body.model === "string" ? body.model.trim().slice(0, 60) : ""
  const year = typeof body.year === "string" ? body.year.trim().slice(0, 10) : ""

  if (!name || name.length < 2) {
    res.status(400).json({ error: "Please enter your name." })
    return
  }
  if (phone.replace(/\D/g, "").length < 9) {
    res.status(400).json({ error: "Please enter a valid phone number." })
    return
  }

  try {
    const lead = await createBooking({
      customer: { name, phone, email: email || undefined },
      vehicle: { make: make || undefined, model: model || undefined, year: year || undefined },
      service: service || undefined,
      message: message || undefined,
    })
    void notifyTeam(lead)
    res.status(201).json({ ok: true, id: lead.id })
  } catch (err) {
    console.error("[book]", err)
    res.status(500).json({ error: "Could not send booking. Please try again." })
  }
})

/* ---------------- public website CMS copy ---------------- */
app.get("/api/site", async (_req, res) => {
  try {
    res.json(await getSiteContent())
  } catch (err) {
    console.error("[site]", err)
    res.status(500).json({ error: "Could not load site content." })
  }
})

/* ---------------- public gallery (Cloudinary-backed when seeded) ---------------- */
app.get("/api/gallery", async (_req, res) => {
  try {
    const images = await listGallery()
    res.json(images)
  } catch (err) {
    console.error("[gallery]", err)
    res.status(500).json({ error: "Could not load gallery." })
  }
})

/* ---------------- staff dashboard API ---------------- */
function sha(value: string) {
  return crypto.createHash("sha256").update(value).digest()
}

const adminLimiter = rateLimit(40, 60_000)

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expectedPassword = process.env.ADMIN_PASSWORD
  const expectedPasscode = process.env.ADMIN_PASSCODE
  if (!expectedPassword) {
    res.status(503).json({ error: "Dashboard disabled: set ADMIN_PASSWORD in .env" })
    return
  }
  if (!expectedPasscode) {
    res.status(503).json({ error: "Dashboard disabled: set ADMIN_PASSCODE in .env" })
    return
  }
  const givenPassword = String(req.header("x-admin-password") ?? "")
  const givenPasscode = String(req.header("x-admin-passcode") ?? "")
  try {
    const passcodeOk = crypto.timingSafeEqual(sha(givenPasscode), sha(expectedPasscode))
    if (!passcodeOk) {
      res.status(401).json({ error: "Wrong passcode" })
      return
    }
    const passwordOk = crypto.timingSafeEqual(sha(givenPassword), sha(expectedPassword))
    if (!passwordOk) {
      res.status(401).json({ error: "Wrong password" })
      return
    }
  } catch {
    res.status(401).json({ error: "Wrong passcode or password" })
    return
  }
  next()
}

app.get("/api/admin/leads", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const all = req.query.all === "1"
    const leads = await listLeads()
    res.json(leads.filter((l) => all || l.status !== "chatting"))
  } catch (err) {
    console.error("[admin/leads]", err)
    res.status(503).json({ error: dbErrorMessage(err) })
  }
})

/** Create a customer job from the CMS (phone → public status page) */
app.post("/api/admin/leads", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const body = req.body ?? {}
    const name = typeof body.customer?.name === "string" ? body.customer.name.trim() : ""
    const phone = typeof body.customer?.phone === "string" ? body.customer.phone.trim() : ""
    if (!name) {
      res.status(400).json({ error: "Customer name is required" })
      return
    }
    if (phone.replace(/\D/g, "").length < 9) {
      res.status(400).json({ error: "Enter a valid phone number (customers use this to check status)" })
      return
    }
    const stage = STAGES.includes(body.workshopStage) ? (body.workshopStage as WorkshopStage) : "received"
    const lead = await createCustomer({
      customer: {
        name,
        phone,
        email: typeof body.customer?.email === "string" ? body.customer.email : undefined,
      },
      vehicle: {
        make: typeof body.vehicle?.make === "string" ? body.vehicle.make : undefined,
        model: typeof body.vehicle?.model === "string" ? body.vehicle.model : undefined,
        year: typeof body.vehicle?.year === "string" ? body.vehicle.year : undefined,
        plate: typeof body.vehicle?.plate === "string" ? body.vehicle.plate : undefined,
        mileage: typeof body.vehicle?.mileage === "string" ? body.vehicle.mileage : undefined,
      },
      issue: typeof body.issue === "string" ? body.issue : undefined,
      fixNotes: typeof body.fixNotes === "string" ? body.fixNotes : undefined,
      repairs: Array.isArray(body.repairs) ? body.repairs : undefined,
      workshopStage: stage,
      progressPercent: typeof body.progressPercent === "number" ? body.progressPercent : undefined,
    })
    res.status(201).json(lead)
  } catch (err) {
    console.error("[admin/create customer]", err)
    res.status(500).json({ error: "Could not create customer" })
  }
})

const STATUSES: LeadStatus[] = ["chatting", "new", "contacted", "closed"]
const STAGES: WorkshopStage[] = ["received", "in_progress", "ready", "paid"]

app.patch("/api/admin/leads/:id/status", adminLimiter, requireAdmin, async (req, res) => {
  const status = req.body?.status as LeadStatus
  if (!STATUSES.includes(status)) {
    res.status(400).json({ error: "Invalid status" })
    return
  }
  try {
    const lead = await setStatus(String(req.params.id), status)
    if (!lead) res.status(404).json({ error: "Not found" })
    else res.json(lead)
  } catch (err) {
    console.error("[admin/status]", err)
    res.status(500).json({ error: "Database error" })
  }
})

app.delete("/api/admin/leads/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    res.json({ ok: await deleteLead(String(req.params.id)) })
  } catch (err) {
    console.error("[admin/delete]", err)
    res.status(500).json({ error: "Database error" })
  }
})

app.get("/api/admin/leads/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const lead = await getLead(String(req.params.id))
    if (!lead) res.status(404).json({ error: "Not found" })
    else res.json(lead)
  } catch (err) {
    console.error("[admin/lead]", err)
    res.status(500).json({ error: "Database error" })
  }
})

/** Admin download of customer invoice PDF */
app.get("/api/admin/leads/:id/invoice", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const lead = await getLead(String(req.params.id))
    if (!lead) {
      res.status(404).json({ error: "Not found" })
      return
    }
    const paid = Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid"
    const hasAmount = typeof lead.invoiceAmount === "number" && lead.invoiceAmount > 0
    if (!paid && !hasAmount) {
      res.status(400).json({ error: "Set an invoice amount before downloading." })
      return
    }
    const pdf = await renderInvoicePdf(lead)
    const filename = `${lead.invoiceNumber || (paid ? "invoice" : "draft-invoice")}.pdf`
    res.setHeader("content-type", "application/pdf")
    res.setHeader("content-disposition", `attachment; filename="${filename}"`)
    res.setHeader("content-length", String(pdf.length))
    res.send(pdf)
  } catch (err) {
    console.error("[admin/invoice]", err)
    res.status(500).json({ error: "Could not prepare invoice." })
  }
})

app.patch("/api/admin/leads/:id/job", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const body = req.body ?? {}
    const patch: Parameters<typeof updateJob>[1] = {}
    if (typeof body.staffNotes === "string") patch.staffNotes = body.staffNotes.slice(0, 2000)
    if (typeof body.fixNotes === "string") patch.fixNotes = body.fixNotes.slice(0, 2000)
    if (typeof body.issue === "string") patch.issue = body.issue.slice(0, 2000)
    if (Array.isArray(body.repairs)) patch.repairs = body.repairs
    if (typeof body.invoiceDescription === "string") patch.invoiceDescription = body.invoiceDescription
    if (typeof body.progressPercent === "number") patch.progressPercent = body.progressPercent
    if (typeof body.invoiceAmount === "number" && Number.isFinite(body.invoiceAmount)) {
      patch.invoiceAmount = body.invoiceAmount
    } else if (typeof body.invoiceAmount === "string" && body.invoiceAmount.trim() !== "") {
      const n = Number(body.invoiceAmount.replace(/,/g, ""))
      if (Number.isFinite(n)) patch.invoiceAmount = n
    }
    if (typeof body.paymentConfirmed === "boolean") patch.paymentConfirmed = body.paymentConfirmed
    if (typeof body.dueDate === "string") patch.dueDate = body.dueDate
    if (typeof body.paymentMethod === "string") patch.paymentMethod = body.paymentMethod
    if (typeof body.amountPaid === "number" && Number.isFinite(body.amountPaid)) {
      patch.amountPaid = body.amountPaid
    } else if (typeof body.amountPaid === "string" && body.amountPaid.trim() !== "") {
      const n = Number(body.amountPaid.replace(/,/g, ""))
      if (Number.isFinite(n)) patch.amountPaid = n
    }
    if (STAGES.includes(body.workshopStage)) patch.workshopStage = body.workshopStage
    if (STATUSES.includes(body.status)) patch.status = body.status
    if (body.customer && typeof body.customer === "object") {
      patch.customer = {
        name: typeof body.customer.name === "string" ? body.customer.name : undefined,
        phone: typeof body.customer.phone === "string" ? body.customer.phone : undefined,
        email: typeof body.customer.email === "string" ? body.customer.email : undefined,
      }
    }
    if (body.vehicle && typeof body.vehicle === "object") {
      patch.vehicle = {
        make: typeof body.vehicle.make === "string" ? body.vehicle.make : undefined,
        model: typeof body.vehicle.model === "string" ? body.vehicle.model : undefined,
        year: typeof body.vehicle.year === "string" ? body.vehicle.year : undefined,
        plate: typeof body.vehicle.plate === "string" ? body.vehicle.plate : undefined,
        mileage: typeof body.vehicle.mileage === "string" ? body.vehicle.mileage : undefined,
      }
    }
    const lead = await updateJob(String(req.params.id), patch)
    if (!lead) res.status(404).json({ error: "Not found" })
    else res.json(lead)
  } catch (err) {
    console.error("[admin/job]", err)
    res.status(503).json({ error: dbErrorMessage(err) })
  }
})

app.post(
  "/api/admin/leads/:id/photos",
  adminLimiter,
  requireAdmin,
  (req, res, next) => {
    upload.single("image")(req, res, (err: unknown) => {
      if (!err) {
        next()
        return
      }
      const e = err as { code?: string; message?: string }
      if (e.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "Image is too large (max 8MB)" })
        return
      }
      res.status(400).json({ error: e.message || "Upload failed" })
    })
  },
  async (req, res) => {
    try {
      const id = String(req.params.id)
      if (!req.file) {
        res.status(400).json({ error: "Choose an image to upload" })
        return
      }
      const caption = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 200) : ""
      const uploaded = await uploadJobImage(req.file, id, caption)
      const lead = await addJobPhoto(id, {
        publicId: uploaded.publicId,
        url: uploaded.url,
        thumbUrl: uploaded.thumbUrl,
        caption: caption || uploaded.alt,
        createdAt: new Date().toISOString(),
      })
      if (!lead) res.status(404).json({ error: "Not found" })
      else res.status(201).json(lead)
    } catch (err) {
      console.error("[admin/job photo]", err)
      res.status(500).json({ error: dbErrorMessage(err) })
    }
  }
)

app.delete("/api/admin/leads/:id/photos", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const publicId = typeof req.body?.publicId === "string" ? req.body.publicId.trim() : ""
    if (!publicId) {
      res.status(400).json({ error: "publicId required" })
      return
    }
    if (cloudinaryReady() && !publicId.startsWith("local/")) {
      try {
        await destroyCloudinaryImage(publicId)
      } catch (err) {
        console.warn("[cloudinary destroy]", err)
      }
    }
    const lead = await removeJobPhoto(String(req.params.id), publicId)
    if (!lead) res.status(404).json({ error: "Not found" })
    else res.json(lead)
  } catch (err) {
    console.error("[admin/job photo delete]", err)
    res.status(500).json({ error: "Delete failed" })
  }
})

app.get("/api/admin/site", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    res.json(await getSiteContent())
  } catch (err) {
    console.error("[admin/site]", err)
    res.status(503).json({ error: dbErrorMessage(err) })
  }
})

async function saveAdminSite(req: Request, res: Response) {
  try {
    const body = req.body ?? {}
    const saved = await saveSiteContent({
      hero: body.hero,
      homeServices: body.homeServices,
      about: body.about,
      testimonials: body.testimonials,
      cta: body.cta,
      faq: body.faq,
      servicesPage: body.servicesPage,
      contactPage: body.contactPage,
      statusPage: body.statusPage,
      contactDetails: body.contactDetails,
    })
    res.json(saved)
  } catch (err) {
    console.error("[admin/site save]", err)
    res.status(500).json({ error: "Could not save website sections" })
  }
}

app.put("/api/admin/site", adminLimiter, requireAdmin, saveAdminSite)
app.patch("/api/admin/site", adminLimiter, requireAdmin, saveAdminSite)

app.post(
  "/api/admin/site/image",
  adminLimiter,
  requireAdmin,
  (req, res, next) => {
    upload.single("image")(req, res, (err: unknown) => {
      if (!err) {
        next()
        return
      }
      const e = err as { code?: string; message?: string }
      if (e.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "Image is too large (max 8MB)" })
        return
      }
      res.status(400).json({ error: e.message || "Upload failed" })
    })
  },
  async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Choose an image to upload" })
        return
      }
      const alt = typeof req.body?.alt === "string" ? req.body.alt : ""
      const uploaded = await uploadSiteImage(req.file, alt)
      res.status(201).json({ url: uploaded.url, publicId: uploaded.publicId })
    } catch (err) {
      console.error("[admin/site image]", err)
      const detail = err instanceof Error ? err.message : "Upload failed"
      res.status(500).json({ error: detail })
    }
  }
)

app.get("/api/admin/gallery", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    res.json(await listGallery())
  } catch (err) {
    console.error("[admin/gallery]", err)
    res.status(503).json({ error: dbErrorMessage(err) })
  }
})

app.post(
  "/api/admin/gallery",
  adminLimiter,
  requireAdmin,
  upload.single("image"),
  async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Choose an image to upload" })
        return
      }
      if (!cloudinaryReady()) {
        res.status(503).json({ error: "Cloudinary is not configured in .env" })
        return
      }
      const alt = typeof req.body?.alt === "string" ? req.body.alt.trim() : ""
      const uploaded = await uploadGalleryImage(req.file, alt)
      const saved = await addGalleryImage(uploaded)
      res.status(201).json(saved)
    } catch (err) {
      console.error("[admin/gallery upload]", err)
      res.status(500).json({ error: err instanceof Error ? err.message : "Upload failed" })
    }
  }
)

app.delete("/api/admin/gallery", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const publicId = typeof req.body?.publicId === "string" ? req.body.publicId.trim() : ""
    if (!publicId) {
      res.status(400).json({ error: "publicId required" })
      return
    }
    // Local workshop seeds are files on disk — only remove the Mongo row.
    if (!isLocalGalleryId(publicId) && cloudinaryReady()) {
      try {
        await destroyCloudinaryImage(publicId)
      } catch (err) {
        console.warn("[cloudinary destroy]", err)
      }
    }
    res.json({ ok: await deleteGalleryImage(publicId) })
  } catch (err) {
    console.error("[admin/gallery delete]", err)
    res.status(500).json({ error: "Delete failed" })
  }
})

/** Import / re-sync the local /public/gallery photos into Mongo (idempotent) */
/* ---------------- Finance: expenses, overview, reports, audit ---------------- */
const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith("image/") ||
      file.mimetype === "application/pdf" ||
      /\.(jpe?g|png|webp|pdf)$/i.test(file.originalname || "")
    if (!ok) cb(new Error("Only PDF or image receipts are allowed"))
    else cb(null, true)
  },
})

app.get("/api/admin/expense-categories", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const all = String(req.query.all || "") === "1"
    res.json(await listCategories(all))
  } catch (err) {
    console.error("[categories]", err)
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.post("/api/admin/expense-categories", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name : ""
    const row = await createCategory(name)
    res.status(201).json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not create category" })
  }
})

app.patch("/api/admin/expense-categories/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const row = await updateCategory(String(req.params.id), {
      name: typeof req.body?.name === "string" ? req.body.name : undefined,
      active: typeof req.body?.active === "boolean" ? req.body.active : undefined,
    })
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" })
  }
})

app.get("/api/admin/expenses/summary", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    await ensureDefaultCategories()
    res.json(await expenseSummary())
  } catch (err) {
    console.error("[expenses summary]", err)
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/expenses", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : undefined
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined
    const submittedBy = typeof req.query.submittedBy === "string" ? req.query.submittedBy : undefined
    const status = typeof req.query.status === "string" ? (req.query.status as ExpenseStatus | "all") : "all"
    const paymentMethod =
      typeof req.query.paymentMethod === "string" ? (req.query.paymentMethod as PaymentMethod | "all") : "all"
    const from = typeof req.query.from === "string" ? req.query.from : undefined
    const to = typeof req.query.to === "string" ? req.query.to : undefined
    const vehicleLeadId = typeof req.query.vehicleLeadId === "string" ? req.query.vehicleLeadId : undefined
    const sort = typeof req.query.sort === "string" ? (req.query.sort as "date_desc") : "date_desc"
    const page = Number(req.query.page || 1)
    const limit = Number(req.query.limit || 20)
    res.json(
      await listExpenses({
        q,
        categoryId,
        submittedBy,
        status,
        paymentMethod,
        from,
        to,
        vehicleLeadId,
        sort,
        page,
        limit,
      })
    )
  } catch (err) {
    console.error("[expenses list]", err)
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/expenses/export", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const format = String(req.query.format || "csv")
    const listed = await listExpenses({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      categoryId: typeof req.query.categoryId === "string" ? req.query.categoryId : undefined,
      status: typeof req.query.status === "string" ? (req.query.status as ExpenseStatus | "all") : "all",
      from: typeof req.query.from === "string" ? req.query.from : undefined,
      to: typeof req.query.to === "string" ? req.query.to : undefined,
      page: 1,
      limit: 1000,
      sort: "date_desc",
    })
    if (format === "pdf") {
      const pdf = await renderExpensesPdf(listed.items, "Expense Report")
      res.setHeader("content-type", "application/pdf")
      res.setHeader("content-disposition", 'attachment; filename="expenses.pdf"')
      res.send(pdf)
      return
    }
    const csv = expensesToCsv(listed.items)
    const filename = format === "excel" ? "expenses.xls" : "expenses.csv"
    res.setHeader("content-type", format === "excel" ? "application/vnd.ms-excel" : "text/csv; charset=utf-8")
    res.setHeader("content-disposition", `attachment; filename="${filename}"`)
    res.send(csv)
  } catch (err) {
    console.error("[expenses export]", err)
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.post("/api/admin/expenses", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const body = req.body ?? {}
    const row = await createExpense({
      title: body.title,
      categoryId: body.categoryId,
      amount: body.amount,
      expenseDate: body.expenseDate,
      submittedBy: body.submittedBy,
      paymentMethod: body.paymentMethod,
      description: body.description,
      vendor: body.vendor,
      notes: body.notes,
      vehicleLeadId: body.vehicleLeadId,
    })
    res.status(201).json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not create expense" })
  }
})

app.get("/api/admin/expenses/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const row = await getExpense(String(req.params.id))
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.patch("/api/admin/expenses/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const body = req.body ?? {}
    const row = await updateExpense(String(req.params.id), body)
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Update failed" })
  }
})

app.delete("/api/admin/expenses/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const result = await archiveExpense(String(req.params.id))
    if (!result) res.status(404).json({ error: "Not found" })
    else res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Delete failed" })
  }
})

app.post("/api/admin/expenses/:id/approve", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const row = await approveExpense(String(req.params.id))
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Approve failed" })
  }
})

app.post("/api/admin/expenses/:id/reject", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const reason = typeof req.body?.reason === "string" ? req.body.reason : ""
    const row = await rejectExpense(String(req.params.id), reason)
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Reject failed" })
  }
})

app.post("/api/admin/expenses/:id/pay", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const row = await markExpensePaid(String(req.params.id))
    if (!row) res.status(404).json({ error: "Not found" })
    else res.json(row)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Mark paid failed" })
  }
})

app.post(
  "/api/admin/expenses/:id/receipt",
  adminLimiter,
  requireAdmin,
  (req, res, next) => {
    receiptUpload.single("receipt")(req, res, (err: unknown) => {
      if (!err) {
        next()
        return
      }
      const e = err as { code?: string; message?: string }
      if (e.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "File too large (max 10MB)" })
        return
      }
      res.status(400).json({ error: e.message || "Upload failed" })
    })
  },
  async (req, res) => {
    try {
      const id = String(req.params.id)
      if (!req.file) {
        res.status(400).json({ error: "Choose a receipt file" })
        return
      }
      const cloud = await uploadExpenseReceiptCloudinary(req.file, id)
      const receipt = cloud || saveExpenseReceiptLocal(req.file, id)
      const row = await setExpenseReceipt(id, receipt)
      if (!row) res.status(404).json({ error: "Not found" })
      else res.json(row)
    } catch (err) {
      console.error("[expense receipt]", err)
      res.status(500).json({ error: dbErrorMessage(err) })
    }
  }
)

app.get("/api/admin/finance/overview", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const range = resolveDatePreset(
      typeof req.query.preset === "string" ? req.query.preset : "month",
      typeof req.query.from === "string" ? req.query.from : undefined,
      typeof req.query.to === "string" ? req.query.to : undefined
    )
    res.json(await financialOverview(range))
  } catch (err) {
    console.error("[finance overview]", err)
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/finance/staff", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    res.json(await staffExpenseMonitor())
  } catch (err) {
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/finance/vehicles", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    res.json(await vehicleExpenseMonitor())
  } catch (err) {
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/finance/audit", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const limit = Number(req.query.limit || 100)
    res.json(await listFinanceAudit(limit))
  } catch (err) {
    res.status(500).json({ error: dbErrorMessage(err) })
  }
})

app.get("/api/admin/finance/meta", adminLimiter, requireAdmin, async (_req, res) => {
  res.json({ paymentMethods: PAYMENT_METHODS })
})

app.post("/api/admin/gallery/sync-local", adminLimiter, requireAdmin, async (_req, res) => {
  try {
    const inserted = await ensureLocalGallerySeeded()
    const images = await listGallery()
    res.json({ inserted, total: images.length, images })
  } catch (err) {
    console.error("[admin/gallery sync]", err)
    res.status(500).json({ error: "Could not sync local gallery" })
  }
})

/* ---------------- optional: serve built website from this process ----------------
 * Default is API-only on :3001.
 * Website → Vite :5173 (npm run dev:web)
 * Admin   → Vite :5174 (npm run dev:admin)
 * Set SERVE_WEB=1 only if you intentionally want one process for API + dist.
 */
const serveWeb = /^(1|true|yes)$/i.test(process.env.SERVE_WEB ?? "")
if (serveWeb && fs.existsSync(WEB_DIST_DIR)) {
  app.use(express.static(WEB_DIST_DIR))
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next()
    res.sendFile(path.join(WEB_DIST_DIR, "index.html"))
  })
}

async function initDb() {
  try {
    await connectDb()
    await ensureDefaultCategories()
    const inserted = await ensureLocalGallerySeeded()
    if (inserted > 0) console.log(`Gallery: synced ${inserted} local workshop photos into Mongo`)
  } catch (err) {
    console.error("MongoDB connection failed —", dbErrorMessage(err))
    console.error(err)
  }
}

function logReady(prefix: string) {
  const ai = activeProvider()
  const viaOpenRouter =
    Boolean(process.env.OPENROUTER_API_KEY?.trim()) ||
    /openrouter\.ai/i.test(process.env.OPENAI_BASE_URL ?? "")
  console.log(prefix)
  if (serveWeb) console.log("SERVE_WEB=1 → also serving website dist on this port")
  if (ai === "none") console.warn("AI: no API key — using scripted intake")
  else console.log(`AI: ${ai}${viaOpenRouter ? " via OpenRouter" : ""}`)
  if (!cloudinaryReady()) console.warn("Cloudinary: not configured")
  if (!process.env.ADMIN_PASSWORD) console.warn("ADMIN_PASSWORD missing — admin API disabled")
}

/** Never call listen() on Vercel / Lambda — export the app for the platform instead. */
const serverless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)

void initDb().then(() => {
  if (serverless) {
    logReady("API ready → serverless")
    return
  }
  app.listen(PORT, () => logReady(`API ready → http://localhost:${PORT}`))
})

export default app
