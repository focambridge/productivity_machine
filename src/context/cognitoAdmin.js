// ── src/context/cognitoAdmin.js ───────────────────────────────
// Admin-only Cognito user management, called from the Admin page when a
// role is created (or later assigned) with an email address.
//
// Uses the same signed-in admin's temporary AWS credentials as
// dynamodb.js/bedrock.js (see awsAuth.js) — this only works for accounts
// in the Admins group, because only premortem-admins-role carries the
// cognito-idp:Admin* permissions this needs (see deploy-aws-backend.sh /
// update-admin-permissions.sh). A signed-in non-admin calling this will
// get an AccessDenied error from AWS, not a UI-level block.
//
// Re-invite policy: each user belongs to exactly one project at a time.
// Re-inviting an email (to the same or a different role/project) always
// wipes any existing Cognito account for that email first, then creates
// it fresh — so admins never hit UsernameExistsException from stale
// accounts left over from a previous project assignment.
// ─────────────────────────────────────────────────────────────

import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminAddUserToGroupCommand,
  AdminDeleteUserCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { credentialsProvider } from './awsAuth'

const REGION       = import.meta.env.VITE_AWS_REGION ?? 'eu-north-1'
const USER_POOL_ID = import.meta.env.VITE_COGNITO_USER_POOL_ID

const client = new CognitoIdentityProviderClient({
  region: REGION,
  credentials: credentialsProvider(),
})

/**
 * Delete any existing Cognito account for this email, if one exists.
 * Swallows UserNotFoundException (the common case — nothing to clean up).
 * Any other error is logged but not thrown, so a delete hiccup never
 * blocks the re-invite that follows it.
 *
 * @param {string} email
 */
async function deleteExistingUser(email) {
  try {
    await client.send(new AdminDeleteUserCommand({
      UserPoolId: USER_POOL_ID,
      Username: email,
    }))
    console.log(`[cognitoAdmin] deleteExistingUser → removed existing account for "${email}"`)
  } catch (err) {
    if (err.name === 'UserNotFoundException') {
      // Expected for a genuinely new invite — nothing to do.
      return
    }
    console.warn(`[cognitoAdmin] deleteExistingUser → non-fatal error deleting "${email}"`, err)
  }
}

/**
 * Create a Cognito login for a non-admin, tied permanently to one
 * project + role, and send them Cognito's real invite email (a temporary
 * password they set on first login — no message-action suppression here,
 * unlike add-role-user.sh's CLI flow).
 *
 * Every call first deletes any pre-existing account for this email
 * (from a prior project/role assignment) so the create below always
 * behaves as if the user is brand new. This is the intended flow: a
 * user only ever belongs to one project, and re-adding them elsewhere
 * means starting their Cognito account over from scratch.
 *
 * @param {string} email
 * @param {string} projectId
 * @param {string} roleId
 * @returns {Promise<{ ok: boolean, error: string|null }>}
 */
export async function inviteRoleUser(email, projectId, roleId) {
  console.log(`[cognitoAdmin] inviteRoleUser → email: "${email}" | project_id: "${projectId}" | role_id: "${roleId}"`)

  await deleteExistingUser(email)

  try {
    await client.send(new AdminCreateUserCommand({
      UserPoolId: USER_POOL_ID,
      Username: email,
      UserAttributes: [
        { Name: 'email',            Value: email },
        { Name: 'email_verified',   Value: 'true' },
        { Name: 'custom:project_id', Value: projectId },
        { Name: 'custom:role_id',    Value: roleId },
      ],
      // No MessageAction here — Cognito sends its default invite email
      // (username + temporary password) and leaves the account in
      // FORCE_CHANGE_PASSWORD until they log in and set their own.
    }))

    await client.send(new AdminAddUserToGroupCommand({
      UserPoolId: USER_POOL_ID,
      Username: email,
      GroupName: 'Users',
    }))

    console.log(`[cognitoAdmin] inviteRoleUser → success, invite sent to "${email}"`)
    return { ok: true, error: null }

  } catch (err) {
    console.error('[cognitoAdmin] inviteRoleUser → FAILED', err)

    if (err.name === 'UsernameExistsException') {
      // Shouldn't normally happen now that we delete-then-create, but
      // could still race with a concurrent invite of the same email.
      return { ok: false, error: `${email} still has an account after cleanup — try the invite again.` }
    }
    if (err.name === 'AccessDeniedException') {
      return { ok: false, error: 'Your account is missing the Cognito invite permission — run update-admin-permissions.sh, then sign out and back in.' }
    }
    return { ok: false, error: `Could not send invite: ${err.message}` }
  }
}