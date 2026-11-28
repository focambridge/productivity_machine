// ── src/context/roles.js ──────────────────────────────────────
// CRUD for the 'premortem_roles' table. project_id (S) + id (S) is the
// key. No "locked" flag is stored here — AppContext decides whether
// mutation is allowed (rolesLocked) and simply doesn't call these once
// a project has begun.
//
// Credentials come from the signed-in Cognito user via the Identity
// Pool (see awsAuth.js) — nothing long-lived is bundled into the app.
// ─────────────────────────────────────────────────────────────

import { DynamoDBClient, QueryCommand, BatchWriteItemCommand, PutItemCommand, UpdateItemCommand, DeleteItemCommand } from '@aws-sdk/client-dynamodb'
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb'
import { credentialsProvider } from './awsAuth'

const region = import.meta.env.VITE_AWS_REGION ?? 'eu-north-1'

const client = new DynamoDBClient({
  region,
  credentials: credentialsProvider(),
})

const TABLE = 'premortem_roles'

// Same six roles you had hardcoded, now as data. New projects are
// seeded with these; they're editable on the Admin page until the
// project begins.
export const DEFAULT_ROLES = [
  { id: 'ux',    label: 'UX / UI',      sub: 'Designer',        color: '#8B5CF6', opening: "What does this project need to get right for the people using it — and what are you worried might get in the way?" },
  { id: 'eng',   label: 'Engineering',  sub: 'Developer',       color: '#0EA5E9', opening: "What do you need from this project to do your job well, and what's the thing that would make it really hard if it's not resolved?" },
  { id: 'ped',   label: 'Pedagogy',     sub: 'Learning expert', color: '#10B981', opening: "From a learning perspective, what would make this genuinely effective — and what's the risk that it ends up falling short of that?" },
  { id: 'pm',    label: 'Proj Mgmt',    sub: 'Project manager', color: '#F59E0B', opening: "What do you need in place to run this project well, and what's most likely to cause problems if it isn't sorted early?" },
  { id: 'biz',   label: 'Business',     sub: 'Domain manager',  color: '#EF4444', opening: "What does this project need to deliver commercially, and what's the thing that worries you most about whether it will?" },
  { id: 'sales', label: 'Sales & Mktg', sub: 'Sales team',      color: '#EC4899', opening: "What would make this something you can actually sell, and what's missing right now that would make that hard?" },
]

function slugify(label, existingIds) {
  const base = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'role'
  let id = base, n = 2
  while (existingIds.has(id)) id = `${base}_${n++}`
  return id
}

export function makeRoleId(label, currentRoles = []) {
  return slugify(label, new Set(currentRoles.map(r => r.id)))
}

export async function fetchRoles(projectId) {
  console.log(`[roles] fetchRoles → QUERY | project_id: "${projectId}"`)
  const cmd = new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'project_id = :pid',
    ExpressionAttributeValues: marshall({ ':pid': projectId }),
  })
  try {
    const { Items } = await client.send(cmd)
    const roles = (Items || []).map(unmarshall).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    console.log(`[roles] fetchRoles → ${roles.length} roles found`)
    return roles
  } catch (err) {
    console.error('[roles] fetchRoles → FAILED', err)
    console.warn('FALLBACK: fetchRoles — query failed, returning empty list')
    return []
  }
}

export async function createRolesForProject(projectId, roles) {
  if (!roles?.length) return false
  console.log(`[roles] createRolesForProject → seeding ${roles.length} roles for "${projectId}"`)

  const items = roles.map((r, i) => marshall({ project_id: projectId, order: i, ...r }, { removeUndefinedValues: true }))
  const chunks = []
  for (let i = 0; i < items.length; i += 25) chunks.push(items.slice(i, i + 25))

  try {
    for (const chunk of chunks) {
      await client.send(new BatchWriteItemCommand({
        RequestItems: { [TABLE]: chunk.map(Item => ({ PutRequest: { Item } })) },
      }))
    }
    return true
  } catch (err) {
    console.error('[roles] createRolesForProject → FAILED', err)
    console.warn('FALLBACK: createRolesForProject — write failed, project has no roles')
    return false
  }
}

export async function addRole(projectId, role, currentRoles = []) {
  const id = role.id || makeRoleId(role.label, currentRoles)
  const item = { ...role, project_id: projectId, id, order: currentRoles.length }

  console.log(`[roles] addRole → PUT | project_id: "${projectId}" | id: "${id}"`)
  try {
    await client.send(new PutItemCommand({ TableName: TABLE, Item: marshall(item, { removeUndefinedValues: true }) }))
    return item
  } catch (err) {
    console.error('[roles] addRole → FAILED', err)
    console.warn('FALLBACK: addRole — write failed, role was NOT added')
    return null
  }
}

export async function updateRole(projectId, roleId, patch) {
  const keys = Object.keys(patch)
  if (!keys.length) return true

  const names = {}, values = {}
  const sets = keys.map((k, i) => {
    names[`#k${i}`] = k
    values[`:v${i}`] = patch[k]
    return `#k${i} = :v${i}`
  })

  try {
    await client.send(new UpdateItemCommand({
      TableName: TABLE,
      Key: marshall({ project_id: projectId, id: roleId }),
      UpdateExpression: `SET ${sets.join(', ')}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: marshall(values),
    }))
    return true
  } catch (err) {
    console.error('[roles] updateRole → FAILED', err)
    console.warn('FALLBACK: updateRole — write failed, role was NOT updated')
    return false
  }
}

export async function removeRole(projectId, roleId) {
  try {
    await client.send(new DeleteItemCommand({ TableName: TABLE, Key: marshall({ project_id: projectId, id: roleId }) }))
    return true
  } catch (err) {
    console.error('[roles] removeRole → FAILED', err)
    console.warn('FALLBACK: removeRole — delete failed, role was NOT removed')
    return false
  }
}

export async function deleteRolesForProject(projectId) {
  const roles = await fetchRoles(projectId)
  if (!roles.length) return true
  try {
    await Promise.all(roles.map(r => removeRole(projectId, r.id)))
    return true
  } catch (err) {
    console.error('[roles] deleteRolesForProject → FAILED', err)
    return false
  }
}
