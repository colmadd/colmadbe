import { effectiveProgress, findLeadByPhone, type ChatMessage, type Lead, type WorkshopStage } from "./store.js"

/* ------------------------------------------------------------------ */
/* Lead fields                                                          */
/* ------------------------------------------------------------------ */

type FieldRef = ["customer" | "vehicle" | "root", string]

const FIELD_MAP: Record<string, FieldRef> = {
  name: ["customer", "name"],
  phone: ["customer", "phone"],
  email: ["customer", "email"],
  preferred_contact: ["customer", "preferredContact"],
  preferred_time: ["customer", "preferredTime"],
  make: ["vehicle", "make"],
  model: ["vehicle", "model"],
  year: ["vehicle", "year"],
  engine: ["vehicle", "engine"],
  plate: ["vehicle", "plate"],
  vin: ["vehicle", "vin"],
  mileage: ["vehicle", "mileage"],
  issue: ["root", "issue"],
  urgency: ["root", "urgency"],
}

function getField(lead: Lead, key: string): string | undefined {
  const ref = FIELD_MAP[key]
  if (!ref) return undefined
  const [group, prop] = ref
  const bag = (group === "root" ? lead : lead[group]) as Record<string, string | undefined>
  return bag[prop]
}

function setField(lead: Lead, key: string, value: unknown): boolean {
  const ref = FIELD_MAP[key]
  if (!ref || typeof value !== "string") return false
  const clean = value.replace(/\s+/g, " ").trim().slice(0, key === "issue" ? 1000 : 120)
  if (!clean) return false
  const [group, prop] = ref
  const bag = (group === "root" ? lead : lead[group]) as Record<string, string | undefined>
  bag[prop] = clean
  return true
}

/** Needed for a normal handover. */
const REQUIRED = ["name", "phone", "make", "model", "year", "issue"]

function missing(lead: Lead, keys = REQUIRED) {
  return keys.filter((k) => !getField(lead, k))
}

function collected(lead: Lead) {
  const out: Record<string, string> = {}
  for (const key of Object.keys(FIELD_MAP)) {
    const v = getField(lead, key)
    if (v) out[key] = v
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Tools the AI can call                                                */
/* ------------------------------------------------------------------ */

const UPDATE_PROPS = Object.fromEntries(
  Object.keys(FIELD_MAP).map((k) => [k, { type: "string" }])
)

const TOOLS = [
  {
    name: "update_lead",
    description:
      "Save customer / vehicle / issue details as soon as the customer gives them. Only include fields the customer actually stated. Call it every time you learn something new.",
    schema: {
      type: "object",
      properties: {
        ...UPDATE_PROPS,
        name: { type: "string", description: "Customer's name" },
        phone: { type: "string", description: "Phone / WhatsApp number" },
        make: { type: "string", description: "Car make, e.g. BMW" },
        model: { type: "string", description: "Car model, e.g. 320d (F30)" },
        year: { type: "string", description: "Model year" },
        issue: { type: "string", description: "What's wrong / what service is needed, in the customer's words" },
        urgency: { type: "string", description: "e.g. car won't start, can wait a week" },
        preferred_time: { type: "string", description: "When the customer can come in or be called" },
      },
    },
  },
  {
    name: "handover_to_team",
    description:
      "Pass this customer to the workshop team with everything collected. Call it once the required details are collected and the customer is happy to proceed, or immediately if the customer asks for a human. Use force=true only when the customer insists on a human before giving every detail (name and a phone or email are still required).",
    schema: {
      type: "object",
      properties: {
        force: { type: "boolean" },
        reason: { type: "string", description: "Short note for the team" },
      },
    },
  },
  {
    name: "lookup_car_status",
    description:
      "Look up an existing workshop job by the customer's phone / WhatsApp number and return the current status. Use this whenever the customer asks about their car status, progress, collection, or repair updates.",
    schema: {
      type: "object",
      properties: {
        phone: { type: "string", description: "Phone number used when the car was booked in" },
      },
      required: ["phone"],
    },
  },
] as const

const STAGE_LABEL: Record<WorkshopStage, string> = {
  received: "Received — logged in our workshop queue",
  in_progress: "In progress — the workshop is working on it",
  ready: "Ready for collection",
  paid: "Paid and closed",
}

async function formatJobStatus(phone: string): Promise<string> {
  const job = await findLeadByPhone(phone)
  if (!job) {
    return `No workshop job found for that number yet. Double-check the phone used when booking, or ask the team on WhatsApp. You can also try Check Car Status on the website.`
  }
  const paid = Boolean(job.paymentConfirmed) || job.workshopStage === "paid"
  const stage = (paid ? "paid" : job.workshopStage || "received") as WorkshopStage
  const vehicle = [job.vehicle.year, job.vehicle.make, job.vehicle.model].filter(Boolean).join(" ") || "your car"
  const pct = effectiveProgress(job)
  const lines = [
    `Here's the latest on ${vehicle}:`,
    `• Status: ${STAGE_LABEL[stage] || stage}`,
    `• Progress: about ${pct}%`,
  ]
  if (job.fixNotes?.trim()) lines.push(`• Workshop note: ${job.fixNotes.trim()}`)
  const openRepairs = (job.repairs ?? []).filter((r) => !r.done).map((r) => r.text).filter(Boolean)
  if (openRepairs.length) lines.push(`• Still to finish: ${openRepairs.slice(0, 3).join("; ")}`)
  if (typeof job.invoiceAmount === "number" && job.invoiceAmount > 0) {
    lines.push(`• Amount: ${job.invoiceCurrency || "ZAR"} ${job.invoiceAmount}`)
  }
  lines.push("You can refresh this anytime under Check Car Status on the website.")
  return lines.join("\n")
}

type ToolCtx = { lead: Lead; handedOver: boolean }

async function runToolAsync(name: string, input: Record<string, unknown>, ctx: ToolCtx): Promise<string> {
  if (name === "lookup_car_status") {
    const phone =
      (typeof input.phone === "string" ? input.phone : "") || ctx.lead.customer.phone || ""
    if (phone.replace(/\D/g, "").length < 9) {
      return "Need a valid phone number to look up the job. Ask the customer for the number they booked with."
    }
    return formatJobStatus(phone)
  }
  return runTool(name, input, ctx)
}

function runTool(name: string, input: Record<string, unknown>, ctx: ToolCtx): string {
  const { lead } = ctx
  if (name === "update_lead") {
    const saved: string[] = []
    for (const [key, value] of Object.entries(input ?? {})) {
      if (setField(lead, key, value)) saved.push(key)
    }
    const stillMissing = missing(lead)
    return JSON.stringify({ saved, still_missing: stillMissing })
  }

  if (name === "handover_to_team") {
    if (lead.status !== "chatting") {
      return "Already handed over — the team has been notified. Tell the customer they will be contacted shortly."
    }
    const force = input?.force === true
    const hasContact = !!(lead.customer.phone || lead.customer.email)
    const stillMissing = missing(lead)
    if (!lead.customer.name || !hasContact) {
      return `Cannot hand over yet: need the customer's name and a phone number or email. Ask for: ${missing(lead, ["name", "phone"]).join(", ") || "phone or email"}.`
    }
    if (stillMissing.length && !force) {
      return `Cannot hand over yet: still missing ${stillMissing.join(", ")}. Ask the customer for these first (one or two at a time).`
    }
    lead.status = "new"
    lead.handedOverAt = new Date().toISOString()
    lead.incomplete = stillMissing.length > 0
    ctx.handedOver = true
    return "Handed over. The team has been notified with all details. Tell the customer the team will contact them shortly."
  }
  return "Unknown tool"
}

/* ------------------------------------------------------------------ */
/* System prompt                                                        */
/* ------------------------------------------------------------------ */

function systemPrompt(lead: Lead, opts?: { useTools?: boolean }) {
  const info = process.env.WORKSHOP_INFO?.trim()
  const useTools = opts?.useTools !== false
  const toolRules = useTools
    ? `- Call update_lead every time the customer gives you new information.
- When the required details are collected, briefly confirm them back and ask if anything is wrong; then call handover_to_team.
- If the customer asks for a person, is upset, or has an emergency, call handover_to_team right away (name and a phone number are still required).
- If they ask about car status / progress / collection, call lookup_car_status with their phone number.`
    : `- Do NOT output tool calls, XML, function calls, DSML, JSON tool payloads, or markup of any kind.
- Reply in plain natural language only.
- Ask for the next missing detail (one or two things at a time). The system saves what the customer typed.
- If they ask about car status, the system may already have looked it up — confirm helpfully. Never say you cannot check status.`

  return `You are the virtual assistant of Colmad Auto, a mechanical workshop that specialises in German engines and cars (BMW, Mercedes-Benz, Audi, VW, Porsche, Mini, etc.).

Your job: greet customers, understand what they need, and collect the details the mechanics need — then hand the customer over to the team.

Collect (ask one or two things at a time, conversationally):
- Name and phone/WhatsApp number (email optional)
- Vehicle: make, model, year (engine, registration plate, VIN and mileage are helpful but optional)
- The problem or service needed, in their words, and how urgent it is
- When they can bring the car in / be called

Rules:
${toolRules}
- Safety: if the customer describes smoke, fire, fuel leaks, brake failure or a warning light with unsafe driving, tell them to stop driving and avoid driving the car, and hand over as urgent.
- NEVER invent prices, quotes, diagnoses, opening hours or availability. You can say the team will confirm those. Do not promise outcomes.
- Keep replies short (1–3 sentences), friendly and plain. Reply in the language the customer writes in.
- Only discuss car repair, servicing and the workshop. Politely decline anything else.
- If they ask to check car status / track a job, look it up with lookup_car_status (or ask for the booking phone number first). Summarise the status clearly — do not say you cannot look it up.
${info ? `\nWorkshop info you may share:\n${info}\n` : ""}
Details collected so far (JSON): ${JSON.stringify(collected(lead))}
Still missing for a handover: ${JSON.stringify(missing(lead))}
Handover status: ${lead.status === "chatting" ? "not handed over yet" : "ALREADY HANDED OVER — the team has the details; just help with follow-up questions"}`
}

/** Strip leaked tool-call markup some free models dump into chat text. */
function sanitizeAssistantText(raw: string): string {
  let text = raw
  // If the model dumped tool markup with little/no real prose, drop it entirely.
  if (
    /update_lead|handover_to_team|save_field|tool_call|<\/?invoke|parameter\s+name=|DSML/i.test(text) &&
    text.replace(/<[^>]+>/g, " ").replace(/[|/\\{}[\]"'=]/g, " ").trim().length < 40
  ) {
    return ""
  }
  text = text.replace(/```(?:xml|json|tool|function)?[\s\S]*?```/gi, " ")
  text = text.replace(/<\|[\s\S]*?\|>/g, " ")
  text = text.replace(/<\/?[^>\n]{0,80}>/g, " ")
  text = text.replace(/\b(?:update_lead|handover_to_team|save_field)\b/gi, " ")
  text = text.replace(/\n{3,}/g, "\n\n")
  return text.replace(/\s+/g, " ").trim()
}

/** Pull obvious fields from the latest user message when tools are off. */
function captureFromUserText(lead: Lead, userText: string) {
  const text = userText.trim()
  if (!text) return

  const phone = text.match(/(?:\+?\d[\d\s\-()]{7,}\d)/)?.[0]
  if (phone) {
    const digits = phone.replace(/\D/g, "")
    if (digits.length >= 8 && digits.length <= 15) setField(lead, "phone", phone)
  }

  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]
  if (email) setField(lead, "email", email)

  // Short single-token reply often answers the pending question
  if (lead.meta.pending && text.length <= 80 && !/\n/.test(text)) {
    const pending = lead.meta.pending
    if (pending === "phone" && phone) {
      lead.meta.pending = undefined
    } else if (pending !== "phone" && pending !== "email") {
      if (setField(lead, pending, text)) lead.meta.pending = undefined
    }
  }
}

/* ------------------------------------------------------------------ */
/* LLM providers                                                        */
/* ------------------------------------------------------------------ */

type Provider = "anthropic" | "openai" | "none"

function openaiKey() {
  return (process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY || "").trim()
}

function openaiEndpoint() {
  const key = openaiKey()
  const openrouter = Boolean(process.env.OPENROUTER_API_KEY?.trim())
  const base = (
    process.env.OPENAI_BASE_URL ||
    (openrouter ? "https://openrouter.ai/api/v1" : "https://api.openai.com")
  ).replace(/\/$/, "")
  const isOpenRouter = /openrouter\.ai/i.test(base) || openrouter
  const model =
    process.env.OPENAI_MODEL ||
    process.env.OPENROUTER_MODEL ||
    (isOpenRouter ? "particle-ai/particle-1:free" : "gpt-4o-mini")
  return { key, base, model, isOpenRouter }
}

export function activeProvider(): Provider {
  const forced = process.env.LLM_PROVIDER as Provider | undefined
  if (forced === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic"
  if (forced === "openai" && openaiKey()) return "openai"
  if (process.env.ANTHROPIC_API_KEY) return "anthropic"
  if (openaiKey()) return "openai"
  return "none"
}

const MAX_TURNS = 5
const BUSY = "Sorry, I'm having trouble right now. Could you say that again?"

async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const payload = JSON.stringify(body)
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: payload,
        signal: AbortSignal.timeout(60_000),
      })
      const data = (await res.json()) as any
      if (!res.ok) throw new Error(`LLM ${res.status}: ${JSON.stringify(data).slice(0, 300)}`)
      return data
    } catch (err) {
      lastErr = err
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

async function askAnthropic(history: ChatMessage[], ctx: ToolCtx): Promise<string> {
  const messages: any[] = history.map((m) => ({ role: m.role, content: m.content }))
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const data = await postJson(
      `${process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com"}/v1/messages`,
      {
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
      },
      {
        model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5",
        max_tokens: 700,
        system: systemPrompt(ctx.lead, { useTools: true }),
        tools: TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
        messages,
      }
    )
    const toolUses = (data.content as any[]).filter((c) => c.type === "tool_use")
    const text = sanitizeAssistantText(
      (data.content as any[])
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("\n")
        .trim()
    )
    if (!toolUses.length) return text || BUSY

    messages.push({ role: "assistant", content: data.content })
    messages.push({
      role: "user",
      content: await Promise.all(
        toolUses.map(async (t) => ({
          type: "tool_result",
          tool_use_id: t.id,
          content: await runToolAsync(t.name, t.input, ctx),
        }))
      ),
    })
  }
  return BUSY
}

async function askOpenAI(history: ChatMessage[], ctx: ToolCtx): Promise<string> {
  const { key, base, model, isOpenRouter } = openaiEndpoint()
  const headers: Record<string, string> = { authorization: `Bearer ${key}` }
  if (isOpenRouter) {
    headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || "https://colmadauto.local"
    headers["X-OpenRouter-Title"] = process.env.OPENROUTER_SITE_NAME || "Colmad Auto"
  }
  const toolsForcedOff = process.env.OPENAI_DISABLE_TOOLS === "1"
  const useTools = !toolsForcedOff && !/:free\b/i.test(model)
  const lastUser = history[history.length - 1]?.content ?? ""
  if (!useTools) captureFromUserText(ctx.lead, lastUser)

  const messages: any[] = [
    { role: "system", content: systemPrompt(ctx.lead, { useTools }) },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ]
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // keep the system prompt fresh: it carries what has been collected so far
    messages[0] = { role: "system", content: systemPrompt(ctx.lead, { useTools }) }
    const body: Record<string, unknown> = {
      model,
      max_tokens: Number(process.env.OPENAI_MAX_TOKENS) || (isOpenRouter ? 400 : 700),
      messages,
    }
    if (useTools) {
      body.tools = TOOLS.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.schema },
      }))
    }
    const data = await postJson(`${base}/chat/completions`, headers, body)
    const msg = data.choices?.[0]?.message
    if (!msg) return BUSY
    const calls = useTools ? ((msg.tool_calls ?? []) as any[]) : []
    const text = sanitizeAssistantText(String(msg.content ?? ""))
    if (!calls.length) {
      if (text) return text
      // Empty / markup-only reply — ask for the next missing detail cleanly
      return nextMissingQuestion(ctx.lead)
    }

    messages.push(msg)
    for (const call of calls) {
      let args: Record<string, unknown> = {}
      try {
        args = JSON.parse(call.function?.arguments || "{}")
      } catch {
        /* ignore bad JSON */
      }
      const name = String(call.function?.name || "")
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: await runToolAsync(name, args, ctx),
      })
    }
  }
  return nextMissingQuestion(ctx.lead)
}

/* ------------------------------------------------------------------ */
/* Scripted fallback (no API key, or the AI provider is down)           */
/* ------------------------------------------------------------------ */

const STEPS: { key: string; q: string; optional?: boolean }[] = [
  { key: "name", q: "What's your name?" },
  { key: "phone", q: "What's the best phone or WhatsApp number to reach you on?" },
  { key: "make", q: "Which make is your car? (for example BMW, Mercedes, Audi, VW)" },
  { key: "model", q: "And which model?" },
  { key: "year", q: "What year is it?" },
  { key: "plate", q: "What's the registration number? (type “skip” if you'd rather not say)", optional: true },
  { key: "issue", q: "Briefly, what's the problem or what service do you need?" },
  { key: "preferred_time", q: "When suits you best for us to call or for you to come in? (or “skip”)", optional: true },
]

function nextMissingQuestion(lead: Lead): string {
  const next = STEPS.find((s) => !getField(lead, s.key) && !lead.meta.skipped.includes(s.key))
  if (!next) {
    return "Thanks — I have your details. Our team will follow up shortly. Anything else to add?"
  }
  lead.meta.pending = next.key
  return next.q
}

const WANTS_HUMAN = /\b(human|real person|person|someone|staff|mechanic|call me|speak to|talk to)\b/i
const SKIP = /^(skip|no|none|n\/a|-|not now|rather not)\b/i

function scripted(lead: Lead, userText: string, ctx: ToolCtx): string {
  const isFirst = lead.transcript.length <= 1 && !lead.meta.pending

  if (lead.status !== "chatting") {
    return "Thanks — our team already has your details and will contact you shortly. Is there anything else you'd like to add?"
  }

  // a first message like "my BMW makes a rattling noise" already describes the problem
  if (isFirst && userText.trim().length >= 25 && !WANTS_HUMAN.test(userText)) {
    setField(lead, "issue", userText)
  }

  if (lead.meta.pending) {
    const step = STEPS.find((s) => s.key === lead.meta.pending)
    lead.meta.pending = undefined
    if (step) {
      if (step.optional && SKIP.test(userText.trim())) lead.meta.skipped.push(step.key)
      else setField(lead, step.key, userText)
    }
  }

  const hasContact = !!(lead.customer.name && (lead.customer.phone || lead.customer.email))
  if (!isFirst && WANTS_HUMAN.test(userText) && hasContact) {
    runTool("handover_to_team", { force: true, reason: "customer asked for a person" }, ctx)
    return "Of course — I've passed everything to our team and someone will contact you shortly."
  }

  const next = STEPS.find((s) => !getField(lead, s.key) && !lead.meta.skipped.includes(s.key))
  if (next) {
    lead.meta.pending = next.key
    const intro = isFirst
      ? "Thanks for getting in touch — I'll take a few quick details so our team can help you properly. "
      : ""
    return intro + next.q
  }

  runTool("handover_to_team", {}, ctx)
  const v = lead.vehicle
  return `Thanks ${lead.customer.name}! I've passed your details (${[v.year, v.make, v.model].filter(Boolean).join(" ")}) to our team. They'll contact you on ${lead.customer.phone} shortly.`
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                   */
/* ------------------------------------------------------------------ */

const STATUS_INTENT =
  /\b(status|progress|track|tracking|where.*(car|job|bmw|merc|audi)|check.*(car|job|status)|how far|ready.*(collect|pickup)|update on (my )?car)\b/i

function extractPhone(text: string): string | undefined {
  const m = text.match(/(?:\+?\d[\d\s\-()]{7,}\d)/)
  if (!m) return undefined
  const digits = m[0].replace(/\D/g, "")
  return digits.length >= 8 && digits.length <= 15 ? m[0] : undefined
}

async function tryStatusReply(lead: Lead, userText: string): Promise<string | null> {
  const wantsStatus = STATUS_INTENT.test(userText) || lead.meta.pending === "status_phone"
  if (!wantsStatus) return null

  const phone = extractPhone(userText) || lead.customer.phone
  if (!phone || phone.replace(/\D/g, "").length < 9) {
    lead.meta.pending = "status_phone"
    return "I can check that for you. What phone number did you book the car in with?"
  }

  if (lead.meta.pending === "status_phone") lead.meta.pending = undefined
  if (!lead.customer.phone) setField(lead, "phone", phone)
  return formatJobStatus(phone)
}

export async function runAgent(
  lead: Lead,
  history: ChatMessage[]
): Promise<{ reply: string; handedOver: boolean; mode: Provider | "scripted" }> {
  const ctx: ToolCtx = { lead, handedOver: false }
  const provider = activeProvider()
  const lastUser = history[history.length - 1]?.content ?? ""

  // Reliable status lookup (works even when free models have tools disabled)
  try {
    const statusReply = await tryStatusReply(lead, lastUser)
    if (statusReply) return { reply: statusReply, handedOver: ctx.handedOver, mode: provider === "none" ? "scripted" : provider }
  } catch (err) {
    console.error("[agent] status lookup failed:", err)
  }

  if (provider !== "none") {
    try {
      const reply = provider === "anthropic" ? await askAnthropic(history, ctx) : await askOpenAI(history, ctx)
      if (reply && reply !== BUSY) return { reply, handedOver: ctx.handedOver, mode: provider }
      console.warn("[agent] Empty LLM reply — falling back to scripted intake")
    } catch (err) {
      console.error("[agent] LLM error, using scripted flow:", err)
    }
  }
  const reply = scripted(lead, lastUser, ctx)
  return { reply, handedOver: ctx.handedOver, mode: "scripted" }
}
