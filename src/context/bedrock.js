// ── src/context/bedrock.js ────────────────────────────────────
// Utility for calling Claude on AWS Bedrock.
// Used for role input validation and extraction.
// Credentials come from the signed-in Cognito user via the Identity
// Pool (see awsAuth.js) — nothing long-lived is bundled into the app.
//
// Model: anthropic.claude-3-5-haiku-20241022-v1:0
// Region: falls back to VITE_BEDROCK_REGION ?? VITE_AWS_REGION
// ─────────────────────────────────────────────────────────────

import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime'
import { credentialsProvider } from './awsAuth'

// ── Client ────────────────────────────────────────────────────
const region = import.meta.env.VITE_BEDROCK_REGION
            ?? import.meta.env.VITE_AWS_REGION
            ?? 'eu-north-1'

console.log(`[bedrock] Initialising BedrockRuntimeClient | region: ${region}`)

const client = new BedrockRuntimeClient({
  region,
  credentials: credentialsProvider(),
})

const MODEL_ID_HAIKU  = 'eu.anthropic.claude-haiku-4-5-20251001-v1:0'
const MODEL_ID_SONNET = 'eu.anthropic.claude-sonnet-4-6'

// ── Core invoke ───────────────────────────────────────────────

/**
 * Send a prompt to Claude Haiku on Bedrock (fast, cheap — used for extraction).
 */
async function invokeClause(systemPrompt, userMessage) {
  console.log(`[bedrock] invokeClause → model: ${MODEL_ID_HAIKU} | system length: ${systemPrompt.length} | user length: ${userMessage.length}`)

  const body = JSON.stringify({
    anthropic_version: 'bedrock-2023-05-31',
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  })

  const cmd = new InvokeModelCommand({
    modelId:     MODEL_ID_HAIKU,
    contentType: 'application/json',
    accept:      'application/json',
    body,
  })

  try {
    console.log('[bedrock] invokeClause → sending InvokeModelCommand…')
    const response  = await client.send(cmd)
    const decoded   = JSON.parse(new TextDecoder().decode(response.body))
    const text      = decoded?.content?.[0]?.text ?? null

    if (!text) {
      console.warn('FALLBACK: invokeClause — response contained no text content')
      return null
    }

    console.log(`[bedrock] invokeClause → success | response length: ${text.length} chars`)
    return text

  } catch (err) {
    console.error('[bedrock] invokeClause → FAILED')
    console.error('[bedrock] invokeClause → error name:', err.name)
    console.error('[bedrock] invokeClause → error message:', err.message)
    console.error('[bedrock] invokeClause → full error:', err)
    console.warn('FALLBACK: invokeClause — Bedrock call failed, returning null')
    return null
  }
}

/**
 * Send a prompt to Claude Sonnet on Bedrock (deeper reasoning — used for synthesis).
 *
 * @param {string} systemPrompt
 * @param {string} userMessage
 * @param {number} maxTokens  defaults to 4096
 * @returns {Promise<string|null>}
 */
export async function invokeClaudeSonnet(systemPrompt, userMessage, maxTokens = 4096) {
  console.log(`[bedrock] invokeClaudeSonnet → model: ${MODEL_ID_SONNET} | system length: ${systemPrompt.length} | user length: ${userMessage.length}`)

  const body = JSON.stringify({
    anthropic_version: 'bedrock-2023-05-31',
    max_tokens: maxTokens,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  })

  const cmd = new InvokeModelCommand({
    modelId:     MODEL_ID_SONNET,
    contentType: 'application/json',
    accept:      'application/json',
    body,
  })

  try {
    console.log('[bedrock] invokeClaudeSonnet → sending InvokeModelCommand…')
    const response = await client.send(cmd)
    const decoded  = JSON.parse(new TextDecoder().decode(response.body))
    const text     = decoded?.content?.[0]?.text ?? null

    if (!text) {
      console.warn('FALLBACK: invokeClaudeSonnet — response contained no text content')
      return null
    }

    console.log(`[bedrock] invokeClaudeSonnet → success | response length: ${text.length} chars`)
    return text

  } catch (err) {
    console.error('[bedrock] invokeClaudeSonnet → FAILED')
    console.error('[bedrock] invokeClaudeSonnet → error name:', err.name)
    console.error('[bedrock] invokeClaudeSonnet → error message:', err.message)
    console.error('[bedrock] invokeClaudeSonnet → full error:', err)
    console.warn('FALLBACK: invokeClaudeSonnet — Bedrock call failed, returning null')
    return null
  }
}

// ── Extraction prompt ─────────────────────────────────────────

const EXTRACTION_SYSTEM_PROMPT = `You are evaluating a stakeholder's written input for a product development project.

Your job is to extract four specific elements from their text and assess whether each is substantively present.

The four required elements are:
1. concern      — a specific worry, risk, or negative outcome they foresee
2. need         — something they believe is essential for the project to succeed
3. solution     — a concrete proposal, recommendation, or direction they are suggesting
4. rationale    — the reasoning or justification behind their solution or position

Rules:
- Extract only what is genuinely present. Do not infer, invent, or paraphrase vaguely.
- If an element is absent or too vague to be meaningful, return null for that field.
- "It seems fine" or generic positive statements do not constitute a valid concern, need, solution, or rationale.
- A solution must be concrete enough to act on. "We should think about it" is not a solution.
- A rationale must explain WHY, not just restate the solution.

Respond ONLY with a valid JSON object in exactly this shape, no preamble, no markdown:
{
  "concern":   "extracted text or null",
  "need":      "extracted text or null",
  "solution":  "extracted text or null",
  "rationale": "extracted text or null",
  "missing":   ["list of field names that are null"],
  "feedback":  "a single sentence of specific, constructive feedback if anything is missing, or null if all four are present"
}`

/**
 * Extract and validate role input against the four required dimensions.
 *
 * @param {string} roleLabel  e.g. "Engineering" — used for logging only
 * @param {string} text       the raw input from the role representative
 * @returns {Promise<ExtractionResult>}
 *
 * ExtractionResult shape:
 * {
 *   concern:   string | null,
 *   need:      string | null,
 *   solution:  string | null,
 *   rationale: string | null,
 *   missing:   string[],
 *   feedback:  string | null,
 *   valid:     boolean,         // true when all four fields are present
 *   error:     string | null,   // set if the call failed entirely
 * }
 */
export async function extractRoleInput(roleLabel, text) {
  console.log(`[bedrock] extractRoleInput → role: "${roleLabel}" | input length: ${text.length} chars`)

  // ── Layer 1: local heuristics ────────────────────────────
  const wordCount = text.trim().split(/\s+/).length
  console.log(`[bedrock] extractRoleInput → word count: ${wordCount}`)

  if (wordCount < 30) {
    console.warn(`FALLBACK: extractRoleInput — input too short (${wordCount} words), skipping Bedrock call`)
    return {
      concern: null, need: null, solution: null, rationale: null,
      missing:  ['concern', 'need', 'solution', 'rationale'],
      feedback: 'Your response is too brief. Please describe your concerns, what the project needs, what you recommend, and why.',
      valid:    false,
      error:    null,
    }
  }

  // ── Layer 2: Bedrock extraction ──────────────────────────
  const raw = await invokeClause(EXTRACTION_SYSTEM_PROMPT, text)

  if (!raw) {
    console.warn('FALLBACK: extractRoleInput — Bedrock returned null, cannot validate input')
    return {
      concern: null, need: null, solution: null, rationale: null,
      missing:  [],
      feedback: null,
      valid:    false,
      error:    'Validation service unavailable. Your input has been saved but could not be checked.',
    }
  }

  // ── Parse JSON response ──────────────────────────────────
  try {
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim()
    const parsed = JSON.parse(cleaned)
    console.log(`[bedrock] extractRoleInput → parsed extraction for "${roleLabel}":`, parsed)

    const valid = parsed.missing?.length === 0
    console.log(`[bedrock] extractRoleInput → valid: ${valid} | missing: [${parsed.missing?.join(', ')}]`)

    return {
      concern:   parsed.concern   ?? null,
      need:      parsed.need      ?? null,
      solution:  parsed.solution  ?? null,
      rationale: parsed.rationale ?? null,
      missing:   parsed.missing   ?? [],
      feedback:  parsed.feedback  ?? null,
      valid,
      error:     null,
    }

  } catch (parseErr) {
    console.error('[bedrock] extractRoleInput → JSON parse failed:', parseErr)
    console.error('[bedrock] extractRoleInput → raw response was:', raw)
    console.warn('FALLBACK: extractRoleInput — could not parse Bedrock response as JSON')
    return {
      concern: null, need: null, solution: null, rationale: null,
      missing:  [],
      feedback: null,
      valid:    false,
      error:    'Validation response could not be read. Your input has been saved.',
    }
  }
}
