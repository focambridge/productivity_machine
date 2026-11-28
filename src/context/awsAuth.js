// ── src/context/awsAuth.js ────────────────────────────────────
// Cognito sign-in + the AWS credentials provider every other client
// (DynamoDB, Bedrock, roles) pulls from. Replaces the old static
// VITE_AWS_ACCESS_KEY_ID / VITE_AWS_SECRET_ACCESS_KEY entirely — nothing
// long-lived is shipped in the bundle any more.
//
// Requires these in .env.local / .env.production (printed by
// deploy-aws-backend.sh):
//   VITE_AWS_REGION
//   VITE_COGNITO_USER_POOL_ID
//   VITE_COGNITO_CLIENT_ID
//   VITE_COGNITO_IDENTITY_POOL_ID
// ─────────────────────────────────────────────────────────────

import { CognitoIdentityProviderClient, InitiateAuthCommand, RespondToAuthChallengeCommand } from '@aws-sdk/client-cognito-identity-provider'
import { fromCognitoIdentityPool } from '@aws-sdk/credential-provider-cognito-identity'

const REGION           = import.meta.env.VITE_AWS_REGION ?? 'eu-north-1'
const USER_POOL_ID     = import.meta.env.VITE_COGNITO_USER_POOL_ID
const APP_CLIENT_ID    = import.meta.env.VITE_COGNITO_CLIENT_ID
const IDENTITY_POOL_ID = import.meta.env.VITE_COGNITO_IDENTITY_POOL_ID
const PROVIDER_NAME    = `cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`

const SESSION_KEY = 'premortem_id_token'

const idp = new CognitoIdentityProviderClient({ region: REGION })

function buildProvider(token) {
  return fromCognitoIdentityPool({
    clientConfig: { region: REGION },
    identityPoolId: IDENTITY_POOL_ID,
    logins: { [PROVIDER_NAME]: token },
  })
}

// Restore a session across page refreshes within the same tab.
let idToken = sessionStorage.getItem(SESSION_KEY) || null
let cachedCredentialsProvider = idToken ? buildProvider(idToken) : null

/**
 * Decode a JWT payload WITHOUT verifying its signature. Used only to
 * decide what to render client-side (default landing page, whether to
 * show admin-only nav links later) — this is NOT a security boundary.
 * Actual data access is governed by the temporary AWS credentials the
 * Identity Pool hands out, not by trusting these claims.
 */
function parseJwt(token) {
  const payload = token.split('.')[1]
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('')
  )
  return JSON.parse(json)
}

// Shared by signIn() and completeNewPassword() once a real ID token exists.
function finishSession(token) {
  idToken = token
  sessionStorage.setItem(SESSION_KEY, token)
  cachedCredentialsProvider = buildProvider(token)
  return parseJwt(token)
}

/**
 * Sign in with email + password (USER_PASSWORD_AUTH — enabled on the app
 * client by deploy-aws-backend.sh).
 *
 * Returns either:
 *   { claims }                                   — signed in, done
 *   { challenge: 'NEW_PASSWORD_REQUIRED', session } — first login after an
 *     email invite (see cognitoAdmin.js); call completeNewPassword() next
 */
export async function signIn(email, password) {
  const res = await idp.send(new InitiateAuthCommand({
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: APP_CLIENT_ID,
    AuthParameters: { USERNAME: email, PASSWORD: password },
  }))

  if (res.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
    console.log('[awsAuth] signIn → NEW_PASSWORD_REQUIRED, needs completeNewPassword()')
    return { challenge: 'NEW_PASSWORD_REQUIRED', session: res.Session }
  }

  if (res.ChallengeName) {
    // Some other challenge type (MFA, etc.) — not set up on this pool,
    // but surface it clearly rather than fail silently if it ever comes up.
    throw new Error(`Sign-in requires an extra step (${res.ChallengeName}) that isn't handled yet — contact an admin.`)
  }

  const token = res.AuthenticationResult?.IdToken
  if (!token) throw new Error('Sign-in did not return an ID token.')

  return { claims: finishSession(token) }
}

/**
 * Complete a NEW_PASSWORD_REQUIRED challenge (first login after an email
 * invite from the Admin page) by setting a real password.
 *
 * @param {string} email
 * @param {string} newPassword
 * @param {string} session  the `session` returned from signIn()'s challenge
 * @returns {Promise<{ claims: object }>}
 */
export async function completeNewPassword(email, newPassword, session) {
  const res = await idp.send(new RespondToAuthChallengeCommand({
    ClientId: APP_CLIENT_ID,
    ChallengeName: 'NEW_PASSWORD_REQUIRED',
    Session: session,
    ChallengeResponses: {
      USERNAME: email,
      NEW_PASSWORD: newPassword,
    },
  }))

  const token = res.AuthenticationResult?.IdToken
  if (!token) throw new Error('Could not complete sign-in after setting a new password.')

  return { claims: finishSession(token) }
}

export function signOut() {
  idToken = null
  cachedCredentialsProvider = null
  sessionStorage.removeItem(SESSION_KEY)
}

export function isSignedIn() {
  return !!idToken
}

/** Decoded claims of the current session, or null if signed out. */
export function currentClaims() {
  return idToken ? parseJwt(idToken) : null
}

export function isAdmin() {
  const claims = currentClaims()
  return !!claims?.['cognito:groups']?.includes('Admins')
}

/** The one project this signed-in non-admin is permanently tied to, or null. */
export function myProjectId() {
  return currentClaims()?.['custom:project_id'] ?? null
}

/** The one role this signed-in non-admin is permanently tied to, or null. */
export function myRoleId() {
  return currentClaims()?.['custom:role_id'] ?? null
}

/**
 * Credential provider for AWS SDK v3 clients (DynamoDBClient,
 * BedrockRuntimeClient, ...). Safe to reference at module load time even
 * before anyone has signed in — it's lazy, and only throws if a request
 * is actually attempted while signed out.
 */
export function credentialsProvider() {
  return async () => {
    if (!cachedCredentialsProvider) {
      throw new Error('Not signed in — please log in before using the app.')
    }
    return cachedCredentialsProvider()
  }
}
