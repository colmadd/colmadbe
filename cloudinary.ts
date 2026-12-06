import fs from "node:fs"
import path from "node:path"
import { v2 as cloudinary } from "cloudinary"
import type { Express } from "express"

import { UPLOADS_DIR } from "./paths.js"

let ready = false

function configure() {
  if (ready) return
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim()
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim()
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim()
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary env vars missing (CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET)")
  }
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  })
  ready = true
}

export function cloudinaryReady() {
  try {
    configure()
    return true
  } catch {
    return false
  }
}

export type UploadedImage = {
  publicId: string
  url: string
  thumbUrl: string
  alt: string
  width?: number
  height?: number
}

function extFor(file: Express.Multer.File) {
  const fromName = path.extname(file.originalname || "").toLowerCase()
  if (fromName && fromName.length <= 5) return fromName
  if (file.mimetype === "image/png") return ".png"
  if (file.mimetype === "image/webp") return ".webp"
  if (file.mimetype === "image/gif") return ".gif"
  return ".jpg"
}

function saveLocalUpload(file: Express.Multer.File, subdir: string, alt = ""): UploadedImage {
  const dir = path.join(UPLOADS_DIR, subdir)
  fs.mkdirSync(dir, { recursive: true })
  const id = `${subdir.replace(/\W+/g, "")}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const ext = extFor(file)
  const filename = `${id}${ext}`
  fs.writeFileSync(path.join(dir, filename), file.buffer)
  const url = `/uploads/${subdir.replace(/\\/g, "/")}/${filename}`
  return {
    publicId: `local/uploads/${subdir.replace(/\\/g, "/")}/${filename}`,
    url,
    thumbUrl: url,
    alt: alt || file.originalname.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
  }
}

/** Save under /public/uploads/site when Cloudinary is unavailable or rejects the upload */
export function saveLocalSiteImage(file: Express.Multer.File, alt = ""): UploadedImage {
  return saveLocalUpload(file, "site", alt)
}

async function uploadToFolder(file: Express.Multer.File, folder: string, alt = ""): Promise<UploadedImage> {
  configure()
  const b64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`
  // Avoid upload-time `transformation` — it has caused Invalid Signature with some Cloudinary keys.
  const result = await cloudinary.uploader.upload(b64, {
    folder,
    resource_type: "image",
  })
  const thumb = cloudinary.url(result.public_id, {
    width: 640,
    height: 480,
    crop: "fill",
    gravity: "auto",
    quality: "auto",
    format: "webp",
  })
  const full = cloudinary.url(result.public_id, {
    width: 1600,
    crop: "limit",
    quality: "auto",
    secure: true,
  })
  return {
    publicId: result.public_id,
    url: full || result.secure_url,
    thumbUrl: thumb,
    alt: alt || file.originalname.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
    width: result.width,
    height: result.height,
  }
}

/** Website gallery uploads */
export async function uploadGalleryImage(file: Express.Multer.File, alt = "") {
  return uploadToFolder(file, "colmadauto/gallery", alt)
}

/** Homepage / CMS service card images — Cloudinary first, local fallback */
export async function uploadSiteImage(file: Express.Multer.File, alt = "") {
  if (cloudinaryReady()) {
    try {
      return await uploadToFolder(file, "colmadauto/site", alt)
    } catch (err) {
      console.error("[cloudinary site upload]", err)
    }
  }
  return saveLocalSiteImage(file, alt)
}

/** Per-job workshop photos (shown on customer status page) — Cloudinary first, local fallback */
export async function uploadJobImage(file: Express.Multer.File, leadId: string, caption = "") {
  const safeId = leadId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "job"
  if (cloudinaryReady()) {
    try {
      return await uploadToFolder(file, `colmadauto/jobs/${safeId}`, caption)
    } catch (err) {
      console.error("[cloudinary job upload]", err)
    }
  }
  return saveLocalUpload(file, `jobs/${safeId}`, caption)
}

export async function destroyCloudinaryImage(publicId: string) {
  configure()
  await cloudinary.uploader.destroy(publicId)
}
