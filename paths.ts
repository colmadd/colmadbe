import path from "node:path"

/** Absolute path to this Express package (`server/`) */
export const SERVER_ROOT = path.resolve(import.meta.dirname)

/** Monorepo root (website + admin live next to this package) */
export const REPO_ROOT = path.resolve(SERVER_ROOT, "..")

/** Shared website public assets (gallery, logo) */
export const PUBLIC_DIR = path.resolve(REPO_ROOT, "public")

/** Built website (optional SERVE_WEB=1) */
export const WEB_DIST_DIR = path.resolve(REPO_ROOT, "dist")

/** API-local uploads (receipts, fallback images) */
export const UPLOADS_DIR = path.resolve(SERVER_ROOT, "uploads")
