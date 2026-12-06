/** Lazy-load PDFKit so font assets can't crash the Vercel cold start. */
export async function createPdfDocument(options?: { size?: string; margin?: number }) {
  const { default: PDFDocument } = await import("pdfkit")
  return new PDFDocument(options)
}
