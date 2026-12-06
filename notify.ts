import nodemailer from "nodemailer"
import type { Lead } from "./store.js"

export function leadSummary(lead: Lead): string {
  const c = lead.customer
  const v = lead.vehicle
  const line = (label: string, value?: string) => (value ? `${label}: ${value}` : null)
  const car = [v.year, v.make, v.model].filter(Boolean).join(" ")
  return [
    lead.incomplete ? "⚠️ Handed over early — some details are missing." : null,
    "— CUSTOMER —",
    line("Name", c.name),
    line("Phone", c.phone),
    line("Email", c.email),
    line("Prefers", c.preferredContact),
    line("Best time", c.preferredTime),
    "",
    "— VEHICLE —",
    line("Car", car),
    line("Engine", v.engine),
    line("Plate", v.plate),
    line("VIN", v.vin),
    line("Mileage", v.mileage),
    "",
    "— ISSUE —",
    lead.issue ?? "(not described)",
    line("Urgency", lead.urgency),
  ]
    .filter((l) => l !== null)
    .join("\n")
}

function transcriptText(lead: Lead): string {
  return lead.transcript
    .map((m) => `${m.role === "user" ? "Customer" : "Assistant"}: ${m.content}`)
    .join("\n")
}

async function sendEmail(lead: Lead) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, NOTIFY_EMAIL, MAIL_FROM } = process.env
  if (!SMTP_HOST || !NOTIFY_EMAIL) return
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 587),
    secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  })
  const car = [lead.vehicle.year, lead.vehicle.make, lead.vehicle.model].filter(Boolean).join(" ")
  await transport.sendMail({
    from: MAIL_FROM ?? SMTP_USER,
    to: NOTIFY_EMAIL,
    replyTo: lead.customer.email,
    subject: `New customer: ${lead.customer.name ?? "Unknown"}${car ? ` — ${car}` : ""}`,
    text: `${leadSummary(lead)}\n\n— CHAT —\n${transcriptText(lead)}`,
  })
}

async function sendTelegram(lead: Lead) {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: `🔧 New customer\n\n${leadSummary(lead)}` }),
  })
  if (!res.ok) throw new Error(`Telegram ${res.status}`)
}

/** Tell the workshop about a handed-over customer. Never throws. */
export async function notifyTeam(lead: Lead) {
  console.log(`\n[handover] ${lead.id}\n${leadSummary(lead)}\n`)
  const results = await Promise.allSettled([sendEmail(lead), sendTelegram(lead)])
  for (const r of results) {
    if (r.status === "rejected") console.error("[notify] failed:", r.reason)
  }
}
