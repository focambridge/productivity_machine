// ── src/context/dynamodb.js ───────────────────────────────────
// Utility for reading/writing the 'premortem' DynamoDB table.
// Credentials come from the signed-in Cognito user via the Identity
// Pool (see awsAuth.js) — nothing long-lived is bundled into the app.
//
// Table key schema:  project_id (S) + iteration (N)
// ─────────────────────────────────────────────────────────────

import { DynamoDBClient, GetItemCommand, PutItemCommand, UpdateItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb'
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb'
import { credentialsProvider } from './awsAuth'

// ── Client ────────────────────────────────────────────────────
const region = import.meta.env.VITE_AWS_REGION ?? 'eu-north-1'

const client = new DynamoDBClient({
  region,
  credentials: credentialsProvider(),
})

const TABLE = 'premortem'
console.log(`[dynamodb] Initialising DynamoDBClient | region: ${region} | table: ${TABLE}`)

// ── Helpers ───────────────────────────────────────────────────

/**
 * Fetch a single record from the premortem table.
 *
 * @param {string} projectId  e.g. "P1"
 * @param {number} iteration  e.g. 1
 * @returns {Promise<object|null>}  plain JS object or null if not found
 */
export async function fetchRecord(projectId, iteration) {
  console.log(`[dynamodb] fetchRecord → GET | table: ${TABLE} | project_id: "${projectId}" | iteration: ${iteration}`)

  const key = { project_id: projectId, iteration }
  console.log('[dynamodb] fetchRecord → marshalled key:', key)

  const cmd = new GetItemCommand({
    TableName: TABLE,
    Key: marshall(key),
  })

  try {
    console.log('[dynamodb] fetchRecord → sending GetItemCommand…')
    const { Item } = await client.send(cmd)

    if (!Item) {
      console.warn(`[dynamodb] fetchRecord → no Item returned for project_id="${projectId}" iteration=${iteration}`)
      console.warn(`FALLBACK: fetchRecord found no record — caller should use hardcoded defaults`)
      return null
    }

    const record = unmarshall(Item)
    console.log('[dynamodb] fetchRecord → success. Unmarshalled record:', record)
    return record

  } catch (err) {
    console.error(`[dynamodb] fetchRecord → FAILED for project_id="${projectId}" iteration=${iteration}`)
    console.error('[dynamodb] fetchRecord → error name:', err.name)
    console.error('[dynamodb] fetchRecord → error message:', err.message)
    console.error('[dynamodb] fetchRecord → full error:', err)
    console.warn(`FALLBACK: fetchRecord threw an error — caller should use hardcoded defaults`)
    return null
  }
}

/**
 * Write (put) a full record back to the table.
 *
 * @param {object} record  Must include project_id (string) and iteration (number).
 * @returns {Promise<boolean>}  true on success
 */
export async function putRecord(record) {
  console.log(`[dynamodb] putRecord → PUT | table: ${TABLE} | project_id: "${record.project_id}" | iteration: ${record.iteration}`)
  console.log('[dynamodb] putRecord → record to write:', record)

  const cmd = new PutItemCommand({
    TableName: TABLE,
    Item: marshall(record, { removeUndefinedValues: true }),
  })

  try {
    console.log('[dynamodb] putRecord → sending PutItemCommand…')
    await client.send(cmd)
    console.log(`[dynamodb] putRecord → success | project_id: "${record.project_id}" | iteration: ${record.iteration}`)
    return true
  } catch (err) {
    console.error(`[dynamodb] putRecord → FAILED for project_id="${record.project_id}" iteration=${record.iteration}`)
    console.error('[dynamodb] putRecord → error name:', err.name)
    console.error('[dynamodb] putRecord → error message:', err.message)
    console.error('[dynamodb] putRecord → full error:', err)
    console.warn(`FALLBACK: putRecord threw an error — changes were NOT persisted to DynamoDB`)
    return false
  }
}

/**
 * Write a single role's raw input to the existing project/iteration row.
 * Uses UpdateItem so only that role's entry in the role_inputs map is
 * touched — all other fields in the record are left exactly as they are.
 *
 * Roles are no longer a fixed set, so there's no lookup table mapping
 * roleId → a specific column name any more — roleId is used directly
 * as the map key.
 *
 * @param {string} projectId  e.g. "P1"
 * @param {number} iteration  e.g. 1
 * @param {string} roleId     e.g. "eng"
 * @param {string} value      the raw text to store
 * @returns {Promise<boolean>}
 */
export async function updateRoleField(projectId, iteration, roleId, value) {
  if (typeof value !== 'string') {
    console.error(`[dynamodb] updateRoleField → value must be a string, got ${typeof value}`)
    console.warn(`FALLBACK: updateRoleField — invalid value type, write aborted`)
    return false
  }

  console.log(`[dynamodb] updateRoleField → UPDATE | table: ${TABLE} | project_id: "${projectId}" | iteration: ${iteration} | role: "${roleId}" | length: ${value.length} chars`)

  const cmd = new UpdateItemCommand({
    TableName: TABLE,
    Key: marshall({ project_id: projectId, iteration }),
    UpdateExpression: 'SET role_inputs.#rid = :value',
    ExpressionAttributeNames:  { '#rid': roleId },
    ExpressionAttributeValues: marshall({ ':value': value }),
  })

  try {
    console.log(`[dynamodb] updateRoleField → sending UpdateItemCommand for role "${roleId}"…`)
    await client.send(cmd)
    console.log(`[dynamodb] updateRoleField → success | role: "${roleId}" updated`)
    return true
  } catch (err) {
    console.error(`[dynamodb] updateRoleField → FAILED | role: "${roleId}" | project_id: "${projectId}" | iteration: ${iteration}`)
    console.error('[dynamodb] updateRoleField → error name:', err.name)
    console.error('[dynamodb] updateRoleField → error message:', err.message)
    console.error('[dynamodb] updateRoleField → full error:', err)
    console.warn(`FALLBACK: updateRoleField — UpdateItem failed, role "${roleId}" was NOT persisted to DynamoDB`)
    return false
  }
}

/**
 * Write a role's assessment JSON to the existing project/iteration row,
 * into the role_assessments map under that role's id.
 *
 * @param {string} projectId  e.g. "P1"
 * @param {number} iteration  e.g. 1
 * @param {string} roleId     e.g. "eng"
 * @param {object} assessment the extracted assessment object to store as JSON string
 * @returns {Promise<boolean>}
 */
export async function updateAssessmentField(projectId, iteration, roleId, assessment) {
  const value = JSON.stringify(assessment)

  console.log(`[dynamodb] updateAssessmentField → UPDATE | table: ${TABLE} | project_id: "${projectId}" | iteration: ${iteration} | role: "${roleId}" | length: ${value.length} chars`)

  const cmd = new UpdateItemCommand({
    TableName: TABLE,
    Key: marshall({ project_id: projectId, iteration }),
    UpdateExpression: 'SET role_assessments.#rid = :value',
    ExpressionAttributeNames:  { '#rid': roleId },
    ExpressionAttributeValues: marshall({ ':value': value }),
  })

  try {
    console.log(`[dynamodb] updateAssessmentField → sending UpdateItemCommand for role "${roleId}"…`)
    await client.send(cmd)
    console.log(`[dynamodb] updateAssessmentField → success | role: "${roleId}" updated`)
    return true
  } catch (err) {
    console.error(`[dynamodb] updateAssessmentField → FAILED | role: "${roleId}" | project_id: "${projectId}" | iteration: ${iteration}`)
    console.error('[dynamodb] updateAssessmentField → error name:', err.name)
    console.error('[dynamodb] updateAssessmentField → error message:', err.message)
    console.error('[dynamodb] updateAssessmentField → full error:', err)
    console.warn(`FALLBACK: updateAssessmentField — UpdateItem failed, role "${roleId}" assessment was NOT persisted to DynamoDB`)
    return false
  }
}

/**
 * Write the full weights map for a project/iteration. Weights live on
 * the per-iteration row (not the roles table) since the same project
 * can carry a different weighting into each iteration.
 *
 * @param {string} projectId  e.g. "P1"
 * @param {number} iteration  e.g. 1
 * @param {object} weights    e.g. { ux: 17, eng: 17, ped: 17, pm: 17, biz: 16, sales: 16 }
 * @returns {Promise<boolean>}
 */
export async function updateWeights(projectId, iteration, weights) {
  console.log(`[dynamodb] updateWeights → UPDATE | table: ${TABLE} | project_id: "${projectId}" | iteration: ${iteration} | roles: ${Object.keys(weights).join(', ')}`)

  const cmd = new UpdateItemCommand({
    TableName: TABLE,
    Key: marshall({ project_id: projectId, iteration }),
    UpdateExpression: 'SET weights = :weights',
    ExpressionAttributeValues: marshall({ ':weights': weights }),
  })

  try {
    console.log('[dynamodb] updateWeights → sending UpdateItemCommand…')
    await client.send(cmd)
    console.log('[dynamodb] updateWeights → success')
    return true
  } catch (err) {
    console.error('[dynamodb] updateWeights → FAILED')
    console.error('[dynamodb] updateWeights → error name:', err.name)
    console.error('[dynamodb] updateWeights → error message:', err.message)
    console.error('[dynamodb] updateWeights → full error:', err)
    console.warn('FALLBACK: updateWeights — UpdateItem failed, weights were NOT persisted to DynamoDB')
    return false
  }
}

/**
 * Write the report-tone slider value (0–100: relaxed/informal →
 * businesslike/formal) for a project/iteration.
 *
 * @param {string} projectId  e.g. "P1"
 * @param {number} iteration  e.g. 1
 * @param {number} tone       0–100
 * @returns {Promise<boolean>}
 */
export async function updateTone(projectId, iteration, tone) {
  console.log(`[dynamodb] updateTone → UPDATE | table: ${TABLE} | project_id: "${projectId}" | iteration: ${iteration} | tone: ${tone}`)

  const cmd = new UpdateItemCommand({
    TableName: TABLE,
    Key: marshall({ project_id: projectId, iteration }),
    UpdateExpression: 'SET tone = :tone',
    ExpressionAttributeValues: marshall({ ':tone': tone }),
  })

  try {
    console.log('[dynamodb] updateTone → sending UpdateItemCommand…')
    await client.send(cmd)
    console.log('[dynamodb] updateTone → success')
    return true
  } catch (err) {
    console.error('[dynamodb] updateTone → FAILED')
    console.error('[dynamodb] updateTone → error name:', err.name)
    console.error('[dynamodb] updateTone → error message:', err.message)
    console.warn('FALLBACK: updateTone — UpdateItem failed, tone was NOT persisted to DynamoDB')
    return false
  }
}

/**
 * Delete all rows for a given project_id from the table.
 * Scans for all iterations of the project and deletes each one.
 *
 * @param {string} projectId  e.g. "P_abc123"
 * @returns {Promise<boolean>}
 */
export async function deleteProject(projectId) {
  console.log(`[dynamodb] deleteProject → scanning all rows for project_id: "${projectId}"`)

  const { DeleteItemCommand } = await import('@aws-sdk/client-dynamodb')

  // Scan for all rows with this project_id
  const scanCmd = new ScanCommand({
    TableName: TABLE,
    FilterExpression: 'project_id = :pid',
    ExpressionAttributeValues: marshall({ ':pid': projectId }),
    ProjectionExpression: 'project_id, iteration',
  })

  try {
    const { Items } = await client.send(scanCmd)
    if (!Items?.length) {
      console.warn(`FALLBACK: deleteProject — no rows found for project_id: "${projectId}"`)
      return true
    }

    console.log(`[dynamodb] deleteProject → found ${Items.length} rows to delete`)

    await Promise.all(Items.map(item => {
      const { project_id, iteration } = unmarshall(item)
      console.log(`[dynamodb] deleteProject → deleting project_id: "${project_id}" iteration: ${iteration}`)
      const cmd = new DeleteItemCommand({
        TableName: TABLE,
        Key: marshall({ project_id, iteration }),
      })
      return client.send(cmd)
    }))

    console.log(`[dynamodb] deleteProject → success | deleted all rows for project_id: "${projectId}"`)
    return true

  } catch (err) {
    console.error(`[dynamodb] deleteProject → FAILED for project_id: "${projectId}"`)
    console.error('[dynamodb] deleteProject → error name:', err.name)
    console.error('[dynamodb] deleteProject → error message:', err.message)
    console.warn(`FALLBACK: deleteProject — delete failed, project "${projectId}" was NOT removed`)
    return false
  }
}

/**
 * Scan the table and return one summary entry per project_id,
 * using the record with the highest iteration number.
 *
 * Returns: [{ project_id, name, description, iteration }]
 */
export async function scanProjects() {
  console.log(`[dynamodb] scanProjects → SCAN | table: ${TABLE}`)

  const cmd = new ScanCommand({
    TableName: TABLE,
    ProjectionExpression: 'project_id, iteration, #n, description',
    ExpressionAttributeNames: { '#n': 'name' },
  })

  try {
    const { Items } = await client.send(cmd)
    if (!Items?.length) {
      console.log('[dynamodb] scanProjects → no items found')
      return []
    }

    // Unmarshall and group by project_id, keeping highest iteration
    const byProject = {}
    for (const item of Items) {
      const record = unmarshall(item)
      const pid    = record.project_id
      if (!byProject[pid] || record.iteration > byProject[pid].iteration) {
        byProject[pid] = {
          project_id:  pid,
          name:        record.name        ?? pid,
          description: record.description ?? '',
          iteration:   record.iteration   ?? 1,
        }
      }
    }

    const result = Object.values(byProject).sort((a, b) => a.project_id.localeCompare(b.project_id))
    console.log(`[dynamodb] scanProjects → found ${result.length} projects:`, result.map(p => p.project_id))
    return result

  } catch (err) {
    console.error('[dynamodb] scanProjects → FAILED')
    console.error('[dynamodb] scanProjects → error name:', err.name)
    console.error('[dynamodb] scanProjects → error message:', err.message)
    console.warn('FALLBACK: scanProjects — scan failed, returning empty list')
    return []
  }
}

/**
 * Create a brand new project row at iteration 1 with all fields empty.
 * Role data lives in role_inputs / role_assessments maps rather than
 * fixed per-role columns, since a new project's roles aren't a known
 * fixed set any more — they're seeded separately into premortem_roles.
 * weights starts empty (AppContext fills in an equal-split default on
 * first load); tone starts at 50 (balanced).
 *
 * @param {string} projectId   e.g. "P_abc123"
 * @param {string} name
 * @param {string} description
 * @returns {Promise<boolean>}
 */
export async function createProject(projectId, name, description, context = {}) {
  console.log(`[dynamodb] createProject → creating | project_id: "${projectId}" | name: "${name}"`)

  const record = {
    project_id:  projectId,
    iteration:   1,
    name,
    description,
    problem:    context.problem    ?? '',
    ideal:      context.ideal      ?? '',
    expected:   context.expected   ?? '',
    challenges: context.challenges ?? '',
    assists:    context.assists    ?? '',
    role_inputs:      {},
    role_assessments: {},
    weights:          {},
    tone:             50,
    advice:   '',
    notes:    '',
    report:   '',
    solution: '',
    summary:  '',
  }

  const ok = await putRecord(record)
  if (ok) {
    console.log(`[dynamodb] createProject → success | project_id: "${projectId}"`)
  } else {
    console.warn(`FALLBACK: createProject — putRecord failed for project_id: "${projectId}"`)
  }
  return ok
}

/**
 * Extract the project-context fields from a raw DynamoDB record.
 * These are the five background fields that describe the project.
 */
export function extractProjectContext(record) {
  console.log('[dynamodb] extractProjectContext → extracting from record fields: problem, ideal, expected, challenges, assists')

  const result = {
    problem:    record.problem    ?? (() => { console.warn('FALLBACK: extractProjectContext — "problem" missing from record, using empty string');    return '' })(),
    ideal:      record.ideal      ?? (() => { console.warn('FALLBACK: extractProjectContext — "ideal" missing from record, using empty string');      return '' })(),
    expected:   record.expected   ?? (() => { console.warn('FALLBACK: extractProjectContext — "expected" missing from record, using empty string');   return '' })(),
    challenges: record.challenges ?? (() => { console.warn('FALLBACK: extractProjectContext — "challenges" missing from record, using empty string'); return '' })(),
    assists:    record.assists    ?? (() => { console.warn('FALLBACK: extractProjectContext — "assists" missing from record, using empty string');    return '' })(),
  }

  console.log('[dynamodb] extractProjectContext → result:', result)
  return result
}

/**
 * Extract role-input fields from a raw DynamoDB record.
 * Returns an inputs map shaped as { roleId: { raw, extracted } } so it
 * can be merged directly into AppContext's inputs state.
 *
 * Needs the project's current role list since there's no longer a
 * fixed mapping of role ids to know in advance — roleId is read
 * straight out of the role_inputs / role_assessments maps on the
 * record.
 *
 * @param {object} record
 * @param {Array}  roles   — this project's roles, each with an `id`
 */
export function extractInputs(record, roles) {
  console.log('[dynamodb] extractInputs → reading role_inputs / role_assessments maps from record')

  const rawMap    = record.role_inputs      ?? {}
  const assessMap = record.role_assessments ?? {}

  const inputs = {}
  for (const role of roles) {
    const roleId        = role.id
    const raw           = rawMap[roleId]    ?? ''
    const assessmentRaw = assessMap[roleId] ?? ''

    if (raw || assessmentRaw) {
      const entry = {}

      if (raw) {
        console.log(`[dynamodb] extractInputs → loaded raw for role "${roleId}" | length: ${raw.length} chars`)
        entry.raw = raw
      } else {
        console.log(`FALLBACK: extractInputs — role "${roleId}" raw field empty, skipping raw`)
      }

      if (assessmentRaw) {
        try {
          entry.extracted = JSON.parse(assessmentRaw)
          console.log(`[dynamodb] extractInputs → loaded assessment JSON for role "${roleId}"`)
        } catch (err) {
          console.warn(`FALLBACK: extractInputs — could not parse assessment JSON for role "${roleId}"`, err)
        }
      } else {
        console.log(`FALLBACK: extractInputs — role "${roleId}" assessment JSON empty, skipping`)
      }

      inputs[roleId] = entry
    } else {
      console.log(`FALLBACK: extractInputs — role "${roleId}" is empty or missing, skipping`)
    }
  }

  const loadedCount = Object.keys(inputs).length
  console.log(`[dynamodb] extractInputs → ${loadedCount} of ${roles.length} role inputs loaded:`, Object.keys(inputs))
  return inputs
}

/**
 * Extract synthesis-related fields from a raw DynamoDB record.
 * Returns null when no synthesis data has been stored yet.
 */
export function extractSynthesisFields(record) {
  const { advice, notes, report, solution } = record
  console.log('[dynamodb] extractSynthesisFields → checking fields: advice, notes, report, solution')
  console.log(`[dynamodb] extractSynthesisFields → advice: ${advice ? `${advice.length} chars` : 'empty'} | notes: ${notes ? `${notes.length} chars` : 'empty'} | report: ${report ? `${report.length} chars` : 'empty'} | solution: ${solution ? `${solution.length} chars` : 'empty'}`)

  if (!advice && !notes && !report && !solution) {
    console.warn('FALLBACK: extractSynthesisFields — all synthesis fields empty, returning null')
    return null
  }

  const result = { advice, notes, report, solution }
  console.log('[dynamodb] extractSynthesisFields → result:', result)
  return result
}
