/**
 * Only Express entry Vercel should pick (do not add app.ts / server.ts).
 * Heavy app loads on the first request so a crash returns JSON instead of a blank 500.
 */
import express from "express"
import type { Request, Response } from "express"

const shell = express()
let real: express.Express | null = null
let loading: Promise<express.Express> | null = null

shell.get("/__ping", (_req, res) => {
  res.json({ ok: true, ping: true })
})

async function loadApp() {
  if (real) return real
  if (!loading) {
    loading = import("./colmad-app.js")
      .then((mod) => {
        real = mod.default
        return real
      })
      .catch((err) => {
        loading = null
        throw err
      })
  }
  return loading
}

shell.use(async (req: Request, res: Response) => {
  try {
    const app = await loadApp()
    app(req, res)
  } catch (err) {
    console.error("[colmadbe] app failed to load:", err)
    const message = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? err.stack : undefined
    if (!res.headersSent) {
      res.status(500).json({ error: "FUNCTION_LOAD_FAILED", message, stack })
    }
  }
})

export default shell
