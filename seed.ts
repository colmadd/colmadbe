/**
 * Seed MongoDB with sample jobs + website CMS copy.
 * Usage: npm run seed
 */
import { connectDb } from "./db.js"
import { LeadModel, SiteModel } from "./models.js"
import { DEFAULT_SITE } from "./site-defaults.js"
import { ensureLocalGallerySeeded, listGallery } from "./store.js"

const now = Date.now()
const iso = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString()

const SAMPLE_LEADS = [
  {
    id: "seed-bmw-thabo",
    createdAt: iso(180),
    updatedAt: iso(30),
    status: "new" as const,
    handedOverAt: iso(30),
    workshopStage: "received" as const,
    progressPercent: 15,
    paymentConfirmed: false,
    staffNotes: "Waiting for bay slot.",
    photos: [],
    customer: {
      name: "Thabo Mokoena",
      phone: "0782216944",
      email: "thabo@example.com",
      preferredContact: "WhatsApp",
      preferredTime: "Afternoon",
    },
    vehicle: {
      make: "BMW",
      model: "320i",
      year: "2016",
      engine: "2.0 petrol",
      plate: "CA 123-456",
      mileage: "118000",
    },
    issue: "Engine warning light on and rough idle after cold start.",
    urgency: "This week",
    transcript: [
      { role: "user" as const, content: "Hi, my BMW has a warning light on." },
      { role: "assistant" as const, content: "Sorry to hear that. What's the make, model and year?" },
      { role: "user" as const, content: "2016 BMW 320i. Phone 078 221 6944, Thabo." },
      {
        role: "assistant" as const,
        content: "Thanks Thabo — we've logged this and the workshop will contact you shortly.",
      },
    ],
    meta: { skipped: [] as string[] },
  },
  {
    id: "seed-merc-sarah",
    createdAt: iso(400),
    updatedAt: iso(90),
    status: "contacted" as const,
    handedOverAt: iso(120),
    workshopStage: "in_progress" as const,
    progressPercent: 55,
    paymentConfirmed: false,
    staffNotes: "Pads ordered. Disc skim tomorrow.",
    photos: [],
    customer: {
      name: "Sarah Khan",
      phone: "0825550199",
      preferredContact: "Phone",
      preferredTime: "Morning",
    },
    vehicle: {
      make: "Mercedes-Benz",
      model: "C200",
      year: "2018",
      engine: "1.5 turbo",
      mileage: "72000",
    },
    issue: "Due for major service + front brake squeal.",
    urgency: "Flexible",
    transcript: [
      { role: "user" as const, content: "Need a major service on my C200 and brakes are squealing." },
      { role: "assistant" as const, content: "We can help. What's the best number to reach you on?" },
      { role: "user" as const, content: "082 555 0199 — Sarah." },
    ],
    meta: { skipped: [] as string[] },
  },
  {
    id: "seed-audi-johan",
    createdAt: iso(900),
    updatedAt: iso(40),
    status: "closed" as const,
    handedOverAt: iso(800),
    workshopStage: "ready" as const,
    progressPercent: 100,
    paymentConfirmed: false,
    staffNotes: "Ready for collection. Awaiting payment.",
    invoiceAmount: 4850,
    invoiceCurrency: "ZAR",
    invoiceDescription: "Gearbox diagnostics & repair labour",
    photos: [],
    customer: {
      name: "Johan Pretorius",
      phone: "0714448822",
      email: "johan@example.com",
      preferredContact: "Email",
    },
    vehicle: {
      make: "Audi",
      model: "A4",
      year: "2015",
      engine: "2.0 TDI",
      plate: "CY 88-221",
      mileage: "165000",
    },
    issue: "Gearbox hesitation when cold. Job completed — ready for collection.",
    urgency: "Urgent",
    transcript: [
      { role: "user" as const, content: "My A4 gearbox hesitates when cold." },
      { role: "assistant" as const, content: "Thanks — we'll book diagnostics for that." },
    ],
    meta: { skipped: [] as string[] },
  },
  {
    id: "seed-vw-amina",
    createdAt: iso(1200),
    updatedAt: iso(20),
    status: "closed" as const,
    handedOverAt: iso(1100),
    workshopStage: "paid" as const,
    progressPercent: 100,
    paymentConfirmed: true,
    paidAt: iso(20),
    invoiceNumber: "INV-SEED-AMINA",
    invoiceAmount: 2490,
    invoiceCurrency: "ZAR",
    invoiceDescription: "Minor service + pollen filter",
    staffNotes: "Paid EFT. Invoice issued.",
    photos: [],
    customer: {
      name: "Amina Jacobs",
      phone: "0831112233",
      preferredContact: "WhatsApp",
    },
    vehicle: {
      make: "Volkswagen",
      model: "Golf 7",
      year: "2017",
      plate: "CA 55-901",
      mileage: "98000",
    },
    issue: "Minor service completed and paid.",
    urgency: "Flexible",
    transcript: [
      { role: "user" as const, content: "Book a minor service for my Golf." },
      { role: "assistant" as const, content: "Done — we have your details." },
    ],
    meta: { skipped: [] as string[] },
  },
  {
    id: "seed-chat-open",
    createdAt: iso(10),
    updatedAt: iso(2),
    status: "chatting" as const,
    workshopStage: "received" as const,
    progressPercent: 0,
    paymentConfirmed: false,
    photos: [],
    customer: { name: "Lerato" },
    vehicle: { make: "BMW", model: "X3" },
    issue: "Still gathering details in chat.",
    transcript: [
      { role: "user" as const, content: "Do you work on BMW X3?" },
      { role: "assistant" as const, content: "Yes — German engines are our specialty. What's going on with it?" },
    ],
    meta: { skipped: [] as string[] },
  },
]

async function main() {
  await connectDb()

  let leadsUpserted = 0
  for (const lead of SAMPLE_LEADS) {
    await LeadModel.findOneAndUpdate({ id: lead.id }, { $set: lead }, { upsert: true })
    leadsUpserted++
  }

  const insertedGallery = await ensureLocalGallerySeeded()
  const gallery = await listGallery()

  const site = { ...DEFAULT_SITE, updatedAt: new Date().toISOString() }
  await SiteModel.findOneAndUpdate({ id: "main" }, { $set: site }, { upsert: true })

  console.log(`Seeded ${leadsUpserted} leads (Received / In progress / Ready / Paid).`)
  console.log(
    `Gallery: ${gallery.length} images in Mongo (${insertedGallery} new local workshop photos synced).`
  )
  console.log("Admin: http://localhost:5174  ·  Status test phone: 0714448822")
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
