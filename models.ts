import mongoose, { Schema, type Model } from "mongoose"

export type ChatMessage = { role: "user" | "assistant"; content: string }
export type LeadStatus = "chatting" | "new" | "contacted" | "closed"
/** Friendly workshop stages shown on the public status page + admin Status board */
export type WorkshopStage = "received" | "in_progress" | "ready" | "paid"

export type JobPhoto = {
  publicId: string
  url: string
  thumbUrl: string
  caption?: string
  createdAt: string
}

/** Checklist items for work still left / done — shown on admin + public status */
export type RepairItem = {
  id: string
  text: string
  done: boolean
}

export type Lead = {
  id: string
  createdAt: string
  updatedAt: string
  status: LeadStatus
  handedOverAt?: string
  incomplete?: boolean
  customer: {
    name?: string
    phone?: string
    email?: string
    preferredContact?: string
    preferredTime?: string
  }
  vehicle: {
    make?: string
    model?: string
    year?: string
    engine?: string
    plate?: string
    vin?: string
    mileage?: string
  }
  issue?: string
  urgency?: string
  /** Customer-facing note on what the workshop is fixing */
  fixNotes?: string
  /** Remaining / completed repair tasks (checkbox list) */
  repairs?: RepairItem[]
  transcript: ChatMessage[]
  meta: { pending?: string; skipped: string[] }
  /** Customer-facing repair progress 0–100 */
  progressPercent?: number
  workshopStage?: WorkshopStage
  staffNotes?: string
  photos?: JobPhoto[]
  /** When the car / job was first logged (submitted) */
  receivedAt?: string
  /** When the car was ready / collected */
  collectedAt?: string
  /** Payment / invoice (set when admin confirms paid) */
  paymentConfirmed?: boolean
  paidAt?: string
  invoiceNumber?: string
  invoiceAmount?: number
  invoiceCurrency?: string
  invoiceDescription?: string
  /** Optional payment tracking */
  dueDate?: string
  paymentMethod?: string
  /** Partial payments collected so far */
  amountPaid?: number
}

export type GalleryImage = {
  publicId: string
  url: string
  thumbUrl: string
  alt: string
  order: number
  createdAt: string
}

const chatMessageSchema = new Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
  },
  { _id: false }
)

const jobPhotoSchema = new Schema(
  {
    publicId: { type: String, required: true },
    url: { type: String, required: true },
    thumbUrl: { type: String, required: true },
    caption: String,
    createdAt: { type: String, required: true },
  },
  { _id: false }
)

const repairItemSchema = new Schema(
  {
    id: { type: String, required: true },
    text: { type: String, required: true },
    done: { type: Boolean, default: false },
  },
  { _id: false }
)

const leadSchema = new Schema<Lead>(
  {
    id: { type: String, required: true, unique: true, index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
    status: {
      type: String,
      enum: ["chatting", "new", "contacted", "closed"],
      default: "chatting",
      index: true,
    },
    handedOverAt: String,
    incomplete: Boolean,
    customer: {
      name: String,
      phone: String,
      email: String,
      preferredContact: String,
      preferredTime: String,
    },
    vehicle: {
      make: String,
      model: String,
      year: String,
      engine: String,
      plate: String,
      vin: String,
      mileage: String,
    },
    issue: String,
    urgency: String,
    fixNotes: String,
    repairs: { type: [repairItemSchema], default: [] },
    transcript: { type: [chatMessageSchema], default: [] },
    meta: {
      pending: String,
      skipped: { type: [String], default: [] },
    },
    progressPercent: { type: Number, min: 0, max: 100, default: 0 },
    workshopStage: {
      type: String,
      enum: ["received", "in_progress", "ready", "paid"],
      default: "received",
      index: true,
    },
    staffNotes: String,
    photos: { type: [jobPhotoSchema], default: [] },
    receivedAt: String,
    collectedAt: String,
    paymentConfirmed: { type: Boolean, default: false },
    paidAt: String,
    invoiceNumber: String,
    invoiceAmount: { type: Number, min: 0 },
    invoiceCurrency: { type: String, default: "ZAR" },
    invoiceDescription: String,
    dueDate: String,
    paymentMethod: String,
    amountPaid: { type: Number, min: 0 },
  },
  { versionKey: false }
)

leadSchema.index({ "customer.phone": 1, updatedAt: -1 })

const gallerySchema = new Schema<GalleryImage>(
  {
    publicId: { type: String, required: true, unique: true },
    url: { type: String, required: true },
    thumbUrl: { type: String, required: true },
    alt: { type: String, default: "" },
    order: { type: Number, default: 0, index: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
)

export const LeadModel: Model<Lead> =
  (mongoose.models.Lead as Model<Lead>) || mongoose.model<Lead>("Lead", leadSchema)

export const GalleryModel: Model<GalleryImage> =
  (mongoose.models.GalleryImage as Model<GalleryImage>) ||
  mongoose.model<GalleryImage>("GalleryImage", gallerySchema)

/** Single-document website CMS copy */
const siteSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, default: "main" },
    updatedAt: { type: String, required: true },
    hero: { type: Schema.Types.Mixed, default: {} },
    homeServices: { type: Schema.Types.Mixed, default: {} },
    about: { type: Schema.Types.Mixed, default: {} },
    testimonials: { type: Schema.Types.Mixed, default: {} },
    cta: { type: Schema.Types.Mixed, default: {} },
    faq: { type: Schema.Types.Mixed, default: {} },
    servicesPage: { type: Schema.Types.Mixed, default: {} },
    contactPage: { type: Schema.Types.Mixed, default: {} },
    statusPage: { type: Schema.Types.Mixed, default: {} },
    contactDetails: { type: Schema.Types.Mixed, default: {} },
  },
  { versionKey: false, strict: false }
)

export const SiteModel =
  mongoose.models.SiteContent || mongoose.model("SiteContent", siteSchema)
