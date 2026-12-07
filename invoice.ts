import fs from "node:fs"
import path from "node:path"

import type { Lead } from "./models.js"
import { PUBLIC_DIR, WEB_DIST_DIR } from "./paths.js"
import { createPdfDocument } from "./pdf.js"

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-ZA", { style: "currency", currency: currency || "ZAR" }).format(amount)
  } catch {
    return `${currency || "ZAR"} ${amount.toFixed(2)}`
  }
}

function formatDate(iso?: string) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })
}

function formatDateTime(iso?: string) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function findLogoPath(): string | null {
  const candidates = [
    path.join(PUBLIC_DIR, "logo.png"),
    path.join(WEB_DIST_DIR, "logo.png"),
    path.join(PUBLIC_DIR, "logo.webp"),
    path.join(WEB_DIST_DIR, "logo.webp"),
  ]
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return file
    } catch {
      /* try next */
    }
  }
  return null
}

/** Generate a downloadable PDF invoice buffer */
export async function renderInvoicePdf(lead: Lead): Promise<Buffer> {
  const doc = await createPdfDocument({ size: "A4", margin: 48 })
  return new Promise((resolve, reject) => {
    try {
      const vehicle =
        [lead.vehicle.year, lead.vehicle.make, lead.vehicle.model].filter(Boolean).join(" ") || "Vehicle"
      const amount = typeof lead.invoiceAmount === "number" ? lead.invoiceAmount : 0
      const currency = lead.invoiceCurrency || "ZAR"
      const paid = Boolean(lead.paymentConfirmed) || lead.workshopStage === "paid"
      const inv = lead.invoiceNumber || (paid ? "—" : `DRAFT-${String(lead.id).slice(-6).toUpperCase()}`)
      const desc = lead.invoiceDescription?.trim() || lead.issue?.trim() || "Workshop repair & labour"
      const customer = lead.customer.name?.trim() || "Customer"
      const phone = lead.customer.phone?.trim() || "—"
      const email = lead.customer.email?.trim() || ""
      const submittedAt = lead.receivedAt || lead.handedOverAt || lead.createdAt
      const collectedAt = lead.collectedAt || lead.paidAt || lead.updatedAt
      const repairs = Array.isArray(lead.repairs) ? lead.repairs : []
      const doneRepairs = repairs.filter((r) => r.done && r.text.trim())
      const pendingRepairs = repairs.filter((r) => !r.done && r.text.trim())
      const logoPath = findLogoPath()

      const chunks: Buffer[] = []
      doc.on("data", (chunk: Buffer) => chunks.push(chunk))
      doc.on("end", () => resolve(Buffer.concat(chunks)))
      doc.on("error", reject)

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right
      const left = doc.page.margins.left
      let y = doc.page.margins.top

      // Header: logo + brand + invoice meta
      const logoH = 52
      if (logoPath && !logoPath.endsWith(".webp")) {
        try {
          doc.image(logoPath, left, y, { height: logoH })
        } catch {
          /* skip broken logo */
        }
      }

      const brandX = logoPath && !logoPath.endsWith(".webp") ? left + 70 : left
      doc
        .fillColor("#010180")
        .font("Helvetica-Bold")
        .fontSize(20)
        .text("Colmad Auto", brandX, y + 4, { width: pageWidth / 2 })
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(10)
        .text("German Engines Specialists", brandX, y + 28)

      doc
        .fillColor(paid ? "#047857" : "#b45309")
        .font("Helvetica-Bold")
        .fontSize(9)
        .text(paid ? "PAID" : "AWAITING PAYMENT", brandX, y + 44)

      doc
        .fillColor("#010180")
        .font("Helvetica-Bold")
        .fontSize(14)
        .text(paid ? "TAX INVOICE" : "INVOICE", left, y + 4, { width: pageWidth, align: "right" })
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(10)
        .text(inv, left, y + 24, { width: pageWidth, align: "right" })
      doc.text(
        paid ? `Paid ${formatDate(lead.paidAt || lead.updatedAt)}` : `Issued ${formatDate(lead.updatedAt)}`,
        left,
        y + 38,
        {
          width: pageWidth,
          align: "right",
        }
      )

      y += 72
      doc
        .strokeColor("#010180")
        .lineWidth(2)
        .moveTo(left, y)
        .lineTo(left + pageWidth, y)
        .stroke()
      y += 18

      // Bill to / Vehicle
      const colW = pageWidth / 2 - 10
      doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(9).text("BILL TO", left, y)
      doc.text("VEHICLE", left + colW + 20, y)
      y += 14
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(12).text(customer, left, y, { width: colW })
      doc.text(vehicle, left + colW + 20, y, { width: colW })
      y += 16
      doc.fillColor("#64748b").font("Helvetica").fontSize(10).text(phone, left, y, { width: colW })
      if (lead.vehicle.plate) {
        doc.text(`Plate ${lead.vehicle.plate}`, left + colW + 20, y, { width: colW })
      }
      if (email) {
        y += 14
        doc.text(email, left, y, { width: colW })
      }
      y += 24

      // Submitted / Collected dates box
      const boxH = 48
      doc.roundedRect(left, y, pageWidth, boxH, 8).fillAndStroke("#f8fafc", "#e2e8f0")
      doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(8).text("CAR SUBMITTED", left + 14, y + 10)
      doc.fillColor("#010180").font("Helvetica-Bold").fontSize(11).text(formatDateTime(submittedAt), left + 14, y + 24)
      doc
        .fillColor("#64748b")
        .font("Helvetica-Bold")
        .fontSize(8)
        .text("COLLECTED", left + pageWidth / 2 + 10, y + 10)
      doc
        .fillColor("#010180")
        .font("Helvetica-Bold")
        .fontSize(11)
        .text(formatDateTime(collectedAt), left + pageWidth / 2 + 10, y + 24)
      y += boxH + 18

      if (lead.issue?.trim()) {
        doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(9).text("PROBLEM REPORTED", left, y)
        y += 12
        doc.fillColor("#0f172a").font("Helvetica").fontSize(10).text(lead.issue.trim(), left, y, {
          width: pageWidth,
        })
        y = doc.y + 14
      }

      // Repairs completed
      doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(9).text("REPAIRS COMPLETED", left, y)
      y += 12

      const repairLines =
        doneRepairs.length > 0 ? doneRepairs.map((r) => r.text) : [desc]

      doc
        .fillColor("#64748b")
        .font("Helvetica-Bold")
        .fontSize(8)
        .text("WORK DONE", left + 20, y)
        .text("STATUS", left + pageWidth - 80, y, { width: 80, align: "right" })
      y += 12
      doc
        .strokeColor("#e2e8f0")
        .lineWidth(1)
        .moveTo(left, y)
        .lineTo(left + pageWidth, y)
        .stroke()
      y += 8

      for (const text of repairLines) {
        if (y > doc.page.height - 120) {
          doc.addPage()
          y = doc.page.margins.top
        }
        doc.fillColor("#047857").font("Helvetica-Bold").fontSize(11).text("✓", left, y)
        doc.fillColor("#0f172a").font("Helvetica").fontSize(10).text(text, left + 20, y, {
          width: pageWidth - 110,
        })
        const after = doc.y
        doc
          .fillColor("#047857")
          .font("Helvetica-Bold")
          .fontSize(9)
          .text("Completed", left + pageWidth - 80, y, { width: 80, align: "right" })
        y = Math.max(after, y + 14) + 6
        doc
          .strokeColor("#e2e8f0")
          .moveTo(left, y)
          .lineTo(left + pageWidth, y)
          .stroke()
        y += 8
      }

      if (pendingRepairs.length > 0) {
        doc
          .fillColor("#64748b")
          .font("Helvetica")
          .fontSize(9)
          .text(`Still outstanding: ${pendingRepairs.map((r) => r.text).join("; ")}`, left, y, {
            width: pageWidth,
          })
        y = doc.y + 14
      }

      y += 8
      doc.fillColor("#64748b").font("Helvetica-Bold").fontSize(9).text("CHARGES", left, y)
      y += 12
      doc
        .strokeColor("#e2e8f0")
        .moveTo(left, y)
        .lineTo(left + pageWidth, y)
        .stroke()
      y += 10
      doc.fillColor("#0f172a").font("Helvetica").fontSize(10).text(desc, left, y, { width: pageWidth - 120 })
      const chargeY = y
      doc
        .font("Helvetica-Bold")
        .text(money(amount, currency), left + pageWidth - 120, chargeY, { width: 120, align: "right" })
      y = Math.max(doc.y, chargeY + 14) + 10

      doc
        .fillColor("#010180")
        .font("Helvetica-Bold")
        .fontSize(14)
        .text(`${paid ? "Total paid" : "Amount due"}: ${money(amount, currency)}`, left, y, {
          width: pageWidth,
          align: "right",
        })

      y = Math.max(doc.y, y) + 28
      doc
        .strokeColor("#e2e8f0")
        .moveTo(left, y)
        .lineTo(left + pageWidth, y)
        .stroke()
      y += 12
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(9)
        .text(
          paid
            ? "Payment confirmed by Colmad Auto workshop staff. Thank you for your business."
            : "Please settle this invoice with Colmad Auto. Contact the workshop if you have any questions.",
          left,
          y,
          {
            width: pageWidth,
          }
        )

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}
