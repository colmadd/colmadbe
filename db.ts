import mongoose from "mongoose"

let connecting: Promise<typeof mongoose> | null = null

/** Connect once. Safe to call from routes / seed / server boot. Retries after a failed attempt. */
export async function connectDb() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error("MONGODB_URI is missing from .env")
  if (mongoose.connection.readyState === 1) return mongoose

  if (!connecting) {
    connecting = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 8_000,
      })
      .then((m) => m)
      .catch((err) => {
        connecting = null
        throw err
      })
  }

  return connecting
}

export function mongoReady() {
  return mongoose.connection.readyState === 1
}

export function dbErrorMessage(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err)
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|ServerSelection|ReplicaSetNoPrimary/i.test(msg)) {
    return "MongoDB is unreachable. Check Atlas Network Access (IP allowlist) and that the cluster is running."
  }
  return msg || "Database error"
}
