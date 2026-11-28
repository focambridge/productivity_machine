#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — provision one non-admin user for a project + role
#
# Run this whenever an admin sets up a project's roles (in premortem_roles)
# and needs to give a real person access to fill one of them. Each user
# gets exactly one project_id + one role_id, permanently, stored as custom
# attributes on their Cognito account (custom:project_id / custom:role_id)
# — set up by deploy-aws-backend.sh. Reassigning someone later means
# re-running admin-update-user-attributes for their username, not this
# script (that would try to create a duplicate account).
#
# Usage:
#   export PREMORTEM_USER_POOL_ID=<UserPoolId from deploy-aws-backend.sh>
#   ./add-role-user.sh someone@example.com P_abc123 eng
#
# Note: enforcement of "this user only sees their own role" happens in the
# app's UI (per your MVP decision) — this script only records the
# assignment, it doesn't restrict what the account's AWS credentials can
# technically read from DynamoDB.
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"
USER_POOL_ID="${PREMORTEM_USER_POOL_ID:?Set PREMORTEM_USER_POOL_ID to the User Pool ID printed by deploy-aws-backend.sh}"

EMAIL="${1:?Usage: ./add-role-user.sh <email> <project_id> <role_id>}"
PROJECT_ID="${2:?Usage: ./add-role-user.sh <email> <project_id> <role_id>}"
ROLE_ID="${3:?Usage: ./add-role-user.sh <email> <project_id> <role_id>}"

echo "Creating $EMAIL → project_id=$PROJECT_ID role_id=$ROLE_ID"

aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --user-attributes \
      Name=email,Value="$EMAIL" \
      Name=email_verified,Value=true \
      Name=custom:project_id,Value="$PROJECT_ID" \
      Name=custom:role_id,Value="$ROLE_ID" \
  --message-action SUPPRESS \
  --region "$REGION" --profile "$PROFILE" >/dev/null

TEMP_PASSWORD="Syn$(openssl rand -hex 4)!Aa1"
aws cognito-idp admin-set-user-password \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --password "$TEMP_PASSWORD" \
  --permanent \
  --region "$REGION" --profile "$PROFILE"

# Not strictly required for the IAM role mapping to resolve correctly
# (anyone not in Admins already falls back to the Users role), but keeps
# the Cognito console's user list filterable by group.
aws cognito-idp admin-add-user-to-group \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --group-name Users \
  --region "$REGION" --profile "$PROFILE"

echo "Created: $EMAIL"
echo "Temp password: $TEMP_PASSWORD  (record now — not shown again)"
echo "Assigned: custom:project_id=$PROJECT_ID  custom:role_id=$ROLE_ID"