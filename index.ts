/**
 * Vercel entry — keep this file tiny so load failures return JSON instead of a blank 500.
 * Local dev/start should run `app.ts` directly (see package.json scripts).
 */
import express from "express"

let app: express.Express

try {
  const mod = await import("./app")
  app = mod.default
} catch (err) {
  console.error("[colmadbe] failed to load app:", err)
  app = express()
  app.use((_req, res) => {
    const message = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? err.stack : undefined
    res.status(500).json({
      error: "FUNCTION_LOAD_FAILED",
      message,
      stack,
    })
  })
}

export default app
