// ── src/context/synthesis.js ──────────────────────────────────
// Three-stage synthesis orchestration:
//   Stage 1 — Per-role distillation       (parallel Sonnet calls)
//   Stage 2 — Cross-role analysis         (single Sonnet call)
//   Stage 3 — Report formatting           (single Sonnet call)
//
// Tone is driven by a 0–100 "formality" slider on the Admin page
// (0 = relaxed/informal, 100 = businesslike/formal), persisted per
// project + iteration and passed in as `tone`.
// ─────────────────────────────────────────────────────────────

import { invokeClaudeSonnet } from './bedrock'
import { fetchRecord, putRecord } from './dynamodb'

// ── Tone buckets ────────────────────────────────────────────
// The slider snaps to multiples of 10; these six buckets cover that
// range without needing 11 distinct hand-written paragraphs.
const TONE_BUCKETS = [
  { max: 10,  label: 'Very relaxed', instruction: `very relaxed and informal — casual, warm, conversational. Use contractions freely, plain everyday language, and a friendly, easygoing register, as if chatting with colleagues you know well.` },
  { max: 30,  label: 'Relaxed',      instruction: `relaxed and informal — friendly workshop tone. Use contractions, plain language, and a warm, approachable register.` },
  { max: 50,  label: 'Balanced',     instruction: `balanced — professional but approachable. Some contractions are fine, but keep the language measured rather than overly casual or overly stiff.` },
  { max: 70,  label: 'Businesslike', instruction: `businesslike — professional and measured. Minimal contractions, precise language, a register suited to a stakeholder update rather than a casual chat.` },
  { max: 90,  label: 'Formal',       instruction: `formal and businesslike — precise, structured language. Avoid contractions and colloquialisms; write as you would for a formal stakeholder report.` },
  { max: 100, label: 'Very formal',  instruction: `very formal and businesslike — board-report register. No contractions, no colloquialisms, precise and measured throughout, third-person framing where natural.` },
]

function getToneBucket(value) {
  return TONE_BUCKETS.find(b => value <= b.max) ?? TONE_BUCKETS[TONE_BUCKETS.length - 1]
}

/** Short label for UI display (e.g. the Admin page tag). */
export function toneLabel(value) {
  return getToneBucket(value).label
}

/** Full instruction text for prompts. */
function toneInstruction(value) {
  return getToneBucket(value).instruction
}

// ── Stage 1: per-role position distillation ───────────────────

const POSITION_SYSTEM_PROMPT = `You are a skilled project facilitator preparing for a synthesis session.

You have been given one stakeholder's extracted assessment of a project. Your job is to distil their position into a clear, neutral summary that will be used alongside the other role summaries in a cross-team analysis.

Respond ONLY with a valid JSON object in exactly this shape, no preamble, no markdown:
{
  "core_position": "One sentence capturing what this person most wants from the project",
  "non_negotiables": "One sentence on what they will not compromise on",
  "flexibility": "One sentence on where they seem open to trade-offs",
  "key_risk": "The single most serious risk they have identified"
}`

async function distilPosition(role, assessment) {
  console.log(`[synthesis] distilPosition → role: "${role.label}"`)

  // role.sub exists on the default roles but not necessarily on roles
  // added via the Admin page, so it's optional here.
  const roleHeading = role.sub ? `${role.label} (${role.sub})` : role.label

  const userMessage = `Role: ${roleHeading}

Assessment:
- Concern: ${assessment.concern}
- Need: ${assessment.need}
- Solution: ${assessment.solution}
- Rationale: ${assessment.rationale}`

  const result = await invokeClaudeSonnet(POSITION_SYSTEM_PROMPT, userMessage, 512)

  if (!result) {
    console.warn(`FALLBACK: distilPosition — Bedrock returned null for role "${role.label}", using raw assessment fields`)
    return {
      core_position:   assessment.need    ?? '',
      non_negotiables: assessment.concern ?? '',
      flexibility:     '',
      key_risk:        assessment.concern ?? '',
    }
  }

  try {
    const cleaned = result.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
    const parsed  = JSON.parse(cleaned)
    console.log(`[synthesis] distilPosition → success for role "${role.label}"`)
    return parsed
  } catch (err) {
    console.error(`[synthesis] distilPosition → JSON parse failed for role "${role.label}"`, err)
    console.warn(`FALLBACK: distilPosition — parse error for "${role.label}", using raw assessment fields`)
    return {
      core_position:   assessment.need    ?? '',
      non_negotiables: assessment.concern ?? '',
      flexibility:     '',
      key_risk:        assessment.concern ?? '',
    }
  }
}

// ── Stage 2: cross-role analysis ──────────────────────────────

function buildAnalysisPrompt(projectContext, rolePositions, roleInputs, previousSolution, weights, tone) {
  const positionBlock = rolePositions.map(({ role, position }) => {
    const heading = role.sub ? `${role.label} (${role.sub})` : role.label
    return `
## ${heading}
- Core position: ${position.core_position}
- Non-negotiables: ${position.non_negotiables}
- Flexibility: ${position.flexibility}
- Key risk identified: ${position.key_risk}
`
  }).join('\n')

  const previousContext = previousSolution ? `
## Previous iteration synthesis

This is not the first iteration. The previous synthesis concluded the following — use this to inform how you assess progress, whether tensions have shifted, and what has or hasn't been resolved:

${JSON.stringify(previousSolution, null, 2)}

` : ''

  const roleLabels = rolePositions.map(({ role }) => role.label)

  const weightBlock = rolePositions
    .map(({ role }) => `- ${role.label}: ${weights?.[role.id] ?? 0}%`)
    .join('\n')

  return `You are a skilled project facilitator running a synthesis session with a cross-functional team.

## Project context

**Problem:** ${projectContext.problem}
**Ideal outcome:** ${projectContext.ideal}
**Expected outcome:** ${projectContext.expected}
**Challenges and risks:** ${projectContext.challenges}
**Assists and benefits:** ${projectContext.assists}
${previousContext}
## Team positions

${positionBlock}

## Stakeholder weighting

${weightBlock}

These percentages reflect each role's relative decision-making influence on this project for this iteration. Where roles are in tension, let the more heavily-weighted role's priorities carry more influence over how you frame the resolution and the refined context — but don't simply erase a lower-weighted role's concern; name what they'd be giving up, so the trade-off is visible to the team rather than silent.

## Your task

Analyse these team positions through the lens of the project context and produce a structured synthesis.${previousSolution ? ' Where relevant, note whether previously identified tensions have been resolved, partially addressed, or remain open.' : ''}

Tone: ${toneInstruction(tone)}

Respond ONLY with a valid JSON object in exactly this shape, no preamble, no markdown:
{
  "narrative": "A 3-4 sentence facilitator summary of where the team stands, what the key dynamics are, and what the session needs to achieve. Warm, direct, honest.",

  "metrics": {
    "agreement": <integer 0-100, how much the team agrees overall>,
    "tension": <integer 0-100, level of unresolved tension>,
    "momentum": <integer 0-100, team's capacity to move forward>,
    "clarity": <integer 0-100, how clear the path forward is>
  },

  "ideal_expected_gap": {
    "magnitude": "high|medium|low",
    "description": "One sentence on the gap between ideal and expected outcomes"
  },

  "role_alignment": {
    "<role label>": { "score": <integer 0-100>, "reason": "one sentence" }
  },

  "tensions": [
    {
      "type": "zero_sum|resolvable|deferred",
      "roles": ["Role Label A", "Role Label B"],
      "description": "What the tension is and why it matters",
      "resolution_path": "A concrete suggestion for resolving or managing it"
    }
  ],

  "decisions_required": [
    {
      "decision": "The specific decision that needs to be made",
      "owner": "Role label or 'Team'",
      "urgency": "immediate|this_sprint|this_quarter",
      "unblocks": ["what this decision unblocks"]
    }
  ],

  "refined_context": {
    "problem":    "Refined problem statement incorporating team insights",
    "ideal":      "Refined ideal outcome",
    "expected":   "Refined expected outcome",
    "challenges": "Updated challenges and risks",
    "assists":    "Updated assists and benefits"
  },

  "open_questions": [
    "A specific open question the team needs to answer in the next iteration"
  ]
}

Rules:
- role_alignment must include an entry for every role: ${roleLabels.join(', ')}
- weight stakeholder priorities according to the percentages given above when resolving tensions and shaping refined_context
- tensions: minimum 2, maximum 6
- decisions_required: minimum 2, maximum 6, ordered by urgency
- open_questions: exactly 3
- refined_context must genuinely incorporate the team's input — not just restate the original`
}

// ── Stage 3: narrative report ─────────────────────────────────

function buildFormatSystemPrompt(tone) {
  return `You are formatting a project synthesis analysis into a clean workshop report.

You will receive a JSON analysis object. Transform it into a readable, well-structured report in markdown format.

Tone: ${toneInstruction(tone)}

Structure the report with these exact sections in this order:
1. ## Where We Stand
2. ## Areas of Concern
3. ## What's Working
4. ## Where the Team Agrees
5. ## Where the Team Diverges  
6. ## Creative Solutions
7. ## Building Better Alignment
8. ## Focus for Next Iteration

Rules:
- Use numbered lists for concerns and positives ordered by severity
- Include role names naturally in the text
- Keep each item concise but specific — no padding
- End each section with a single sentence facilitator's note in italic
- Focus for Next Iteration: 3 numbered questions for the team to answer next round`
}

async function formatReport(analysis, tone) {
  console.log('[synthesis] formatReport → formatting analysis into markdown report')

  const userMessage = `Here is the synthesis analysis to format into a workshop report:\n\n${JSON.stringify(analysis, null, 2)}`

  const result = await invokeClaudeSonnet(buildFormatSystemPrompt(tone), userMessage, 3000)

  if (!result) {
    console.warn('FALLBACK: formatReport — Bedrock returned null, returning raw JSON as fallback report')
    return `# Synthesis Report\n\n\`\`\`json\n${JSON.stringify(analysis, null, 2)}\n\`\`\``
  }

  console.log(`[synthesis] formatReport → success | report length: ${result.length} chars`)
  return result
}

// ── Main orchestrator ─────────────────────────────────────────

/**
 * Run the full three-stage synthesis for a project iteration.
 *
 * @param {object} projectContext   — the five context fields from AppContext
 * @param {object} inputs           — the full inputs map { roleId: { raw, extracted, ... } }
 * @param {Array}  roles            — this project's roles, from AppContext
 * @param {object} weights          — { roleId: percentage }, this iteration's stakeholder weighting
 * @param {number} tone             — 0–100, relaxed/informal → businesslike/formal
 * @param {number} projectId        — e.g. 1 (formatted as "P1")
 * @param {number} iteration        — current iteration number
 * @returns {Promise<{ analysis, report, error }>}
 */
export async function runSynthesis(projectContext, inputs, roles, weights, tone, projectId, iteration, onProgress = () => {}) {
  console.log(`[synthesis] runSynthesis → starting | project: ${projectId} | iteration: ${iteration}`)

  onProgress({ stage: 'start', message: 'Getting started…', detail: `Preparing to read all ${roles.length} team perspectives.` })

  // ── Stage 1: distil each role's position ──────────────────
  console.log('[synthesis] Stage 1 → distilling role positions (parallel Sonnet calls)')
  onProgress({ stage: 'stage1', message: 'Reading the room…', detail: 'Understanding each team member\'s core position, what they need, and where they\'re flexible.' })

  const positionResults = await Promise.all(
    roles.map(async role => {
      const assessment = inputs[role.id]?.extracted
      if (!assessment) {
        console.warn(`FALLBACK: runSynthesis Stage 1 — no extracted assessment for role "${role.id}", skipping`)
        return null
      }
      const position = await distilPosition(role, assessment)
      if (position) onProgress({ stage: 'stage1_role', message: `Got ${role.label}'s position`, detail: position.core_position })
      return { role, position }
    })
  )

  const rolePositions = positionResults.filter(Boolean)
  console.log(`[synthesis] Stage 1 → complete | ${rolePositions.length} of ${roles.length} positions distilled`)

  // Need at least 3 (or all roles, if there are fewer than 3) for a
  // meaningful synthesis.
  const minRequired = Math.min(3, roles.length)
  if (rolePositions.length < minRequired) {
    console.error('[synthesis] runSynthesis → insufficient role positions for meaningful synthesis')
    onProgress({ stage: 'error', message: 'Not enough perspectives', detail: `Only ${rolePositions.length} role positions available. At least ${minRequired} are needed.` })
    return {
      analysis: null,
      report:   null,
      error:    `Only ${rolePositions.length} role positions available. At least ${minRequired} are needed for synthesis.`,
    }
  }

  // Build roleInputs array for passing goal/concern preview to ReportsPage
  const roleInputs = roles.map(role => ({
    role: role.label,
    goal: inputs[role.id]?.extracted?.need ?? '',
  }))

  // ── Load previous synthesis if this is iteration > 1 ──────
  let previousSolution = null
  if (iteration > 1) {
    console.log(`[synthesis] runSynthesis → iteration ${iteration} > 1, fetching previous synthesis`)
    onProgress({ stage: 'history', message: 'Checking previous iteration…', detail: 'Loading what was agreed last time to inform this synthesis.' })
    const prevRecord = await fetchRecord(projectId, iteration)
    if (prevRecord?.previous_solution) {
      try {
        previousSolution = JSON.parse(prevRecord.previous_solution)
        console.log('[synthesis] runSynthesis → previous synthesis loaded successfully')
      } catch (err) {
        console.warn('FALLBACK: runSynthesis — could not parse previous_solution, proceeding without it', err)
      }
    } else {
      console.log('FALLBACK: runSynthesis — no previous_solution found in record, treating as first iteration')
    }
  }

  // ── Stage 2: cross-role analysis ──────────────────────────
  console.log('[synthesis] Stage 2 → running cross-role analysis (Sonnet)')
  onProgress({ stage: 'stage2', message: 'Finding where the team agrees and disagrees…', detail: 'Looking across all perspectives to surface shared ground, tensions, and what decisions need to be made.' })

  const analysisPrompt = buildAnalysisPrompt(projectContext, rolePositions, roleInputs, previousSolution, weights, tone)
  const analysisRaw    = await invokeClaudeSonnet(
    'You are a skilled project facilitator producing a structured cross-team synthesis. Respond only with valid JSON.',
    analysisPrompt,
    4096
  )

  if (!analysisRaw) {
    console.warn('FALLBACK: runSynthesis Stage 2 — Sonnet returned null for cross-role analysis')
    onProgress({ stage: 'error', message: 'Analysis failed', detail: 'Something went wrong during the cross-team analysis. Please try again.' })
    return { analysis: null, report: null, error: 'Cross-role analysis failed. Please try again.' }
  }

  let analysis
  try {
    const cleaned = analysisRaw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
    analysis = JSON.parse(cleaned)
    analysis.roleInputs = roleInputs
    console.log('[synthesis] Stage 2 → complete | analysis parsed successfully')
    onProgress({ stage: 'stage2_done', message: 'Analysis complete', detail: `Found ${analysis.tensions?.length ?? 0} tensions, ${analysis.decisions_required?.length ?? 0} decisions needed, and ${analysis.overlaps?.length ?? analysis.open_questions?.length ?? 0} open questions.` })
  } catch (err) {
    console.error('[synthesis] Stage 2 → JSON parse failed', err)
    onProgress({ stage: 'error', message: 'Could not read the analysis', detail: 'The response was received but could not be processed. Please try again.' })
    return { analysis: null, report: null, error: 'Analysis response could not be read. Please try again.' }
  }

  // ── Stage 3: format report ─────────────────────────────────
  console.log('[synthesis] Stage 3 → formatting report (Sonnet)')
  onProgress({ stage: 'stage3', message: 'Writing the report…', detail: 'Turning the analysis into a clear, readable workshop summary your team can act on.' })

  const report = await formatReport(analysis, tone)
  onProgress({ stage: 'stage3_done', message: 'Report written', detail: 'The narrative report is ready.' })

  // ── Persist to DynamoDB ────────────────────────────────────
  console.log('[synthesis] runSynthesis → persisting to DynamoDB')
  onProgress({ stage: 'saving', message: 'Saving everything…', detail: 'Storing the analysis and report so you can always come back to it.' })

  const existing = await fetchRecord(projectId, iteration)
  if (existing) {
    await putRecord({
      ...existing,
      report:   report,
      solution: JSON.stringify(analysis),
    })
    console.log('[synthesis] runSynthesis → persisted report and analysis to DynamoDB')
  } else {
    console.warn('FALLBACK: runSynthesis — could not fetch existing record, DB not updated')
  }

  console.log('[synthesis] runSynthesis → complete')
  onProgress({ stage: 'done', message: 'All done!', detail: 'Your synthesis report is ready to view.' })
  return { analysis, report, error: null }
}