#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — add an admin user
#
# Run this any time AFTER deploy-aws-backend.sh has already created the
# User Pool, to add one more admin account to that SAME pool. Do not
# re-run deploy-aws-backend.sh for this — it will fail immediately trying
# to recreate the DynamoDB tables, which already exist by then.
#
# Usage:
#   export PREMORTEM_USER_POOL_ID=<UserPoolId from deploy-aws-backend.sh>
#   ./add-admin.sh someone@example.com
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"
USER_POOL_ID="${PREMORTEM_USER_POOL_ID:?Set PREMORTEM_USER_POOL_ID to the User Pool ID printed by deploy-aws-backend.sh}"

EMAIL="${1:?Usage: ./add-admin.sh <email>}"

echo "Creating admin: $EMAIL"

aws cognito-idp admin-create-user \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
  --message-action SUPPRESS \
  --region "$REGION" --profile "$PROFILE" >/dev/null

TEMP_PASSWORD="Prem$(openssl rand -hex 4)!Aa1"
aws cognito-idp admin-set-user-password \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --password "$TEMP_PASSWORD" \
  --permanent \
  --region "$REGION" --profile "$PROFILE"

aws cognito-idp admin-add-user-to-group \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --group-name Admins \
  --region "$REGION" --profile "$PROFILE"

echo "Admin created: $EMAIL | password: $TEMP_PASSWORD  (record now — not shown again)"
