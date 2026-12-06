import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

/** Absolute path to this Express package (`server/`) */
export const SERVER_ROOT = path.dirname(fileURLToPath(import.meta.url))

/** Monorepo root (website + admin live next to this package) */
export const REPO_ROOT = path.resolve(SERVER_ROOT, "..")

/** Shared website public assets (gallery, logo) */
export const PUBLIC_DIR = path.resolve(REPO_ROOT, "public")

/** Built website (optional SERVE_WEB=1) */
export const WEB_DIST_DIR = path.resolve(REPO_ROOT, "dist")

/**
 * API-local uploads (receipts, fallback images).
 * On Vercel the deploy FS is read-only — use /tmp instead.
 */
export const UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "colmad-uploads")
  : path.resolve(SERVER_ROOT, "uploads")

/** Create uploads dir when the runtime allows writes. Never throw on import. */
export function ensureUploadsDir() {
  try {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true })
  } catch (err) {
    console.warn("[uploads] could not create directory:", UPLOADS_DIR, err)
  }
}
