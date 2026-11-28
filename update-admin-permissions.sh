#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — add the Cognito-invite permission to an already-deployed
# Admins role
#
# Run this once since you deployed the backend before the email-invite
# feature existed. It creates ONE new IAM policy
# (premortem-admins-cognito-policy), scoped to your existing User Pool, and
# attaches it to the existing premortem-admins-role. It does not touch
# premortem-users-policy, premortem-admins-policy, or anything else already
# deployed — this is purely additive.
#
# Safe to re-run: if premortem-admins-cognito-policy already exists (e.g.
# you ran this before AdminDeleteUser was added below), the script publishes
# a new policy version instead of failing, and prunes old non-default
# versions so you never hit IAM's 5-version-per-policy limit.
#
# Usage:
#   export PREMORTEM_USER_POOL_ID=<UserPoolId from deploy-aws-backend.sh>
#   chmod +x update-admin-permissions.sh
#   ./update-admin-permissions.sh
#
# After running this, admins need to sign out and back in before the new
# permission takes effect — the browser is holding temporary credentials
# issued under the old policy until then.
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"
USER_POOL_ID="${PREMORTEM_USER_POOL_ID:?Set PREMORTEM_USER_POOL_ID to the User Pool ID printed by deploy-aws-backend.sh}"
POLICY_NAME="premortem-admins-cognito-policy"

ACCOUNT_ID=$(aws sts get-caller-identity --profile "$PROFILE" --query 'Account' --output text)

cat > /tmp/premortem-admin-only-permissions.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "CognitoAdminInvite",
      "Effect": "Allow",
      "Action": [
        "cognito-idp:AdminCreateUser",
        "cognito-idp:AdminDeleteUser",
        "cognito-idp:AdminAddUserToGroup",
        "cognito-idp:AdminUpdateUserAttributes",
        "cognito-idp:AdminGetUser"
      ],
      "Resource": "arn:aws:cognito-idp:$REGION:$ACCOUNT_ID:userpool/$USER_POOL_ID"
    }
  ]
}
EOF

ADMIN_COGNITO_POLICY_ARN="arn:aws:iam::${ACCOUNT_ID}:policy/${POLICY_NAME}"

if aws iam get-policy --policy-arn "$ADMIN_COGNITO_POLICY_ARN" --profile "$PROFILE" >/dev/null 2>&1; then
  echo "Policy $POLICY_NAME already exists — publishing a new version with AdminDeleteUser added."

  # IAM allows at most 5 versions per policy. Prune the oldest non-default
  # ones first so create-policy-version never fails on a re-run.
  OLD_VERSIONS=$(aws iam list-policy-versions \
    --policy-arn "$ADMIN_COGNITO_POLICY_ARN" \
    --profile "$PROFILE" \
    --query 'Versions[?IsDefaultVersion==`false`].VersionId' \
    --output text)

  for v in $OLD_VERSIONS; do
    aws iam delete-policy-version \
      --policy-arn "$ADMIN_COGNITO_POLICY_ARN" \
      --version-id "$v" \
      --profile "$PROFILE"
  done

  aws iam create-policy-version \
    --policy-arn "$ADMIN_COGNITO_POLICY_ARN" \
    --policy-document file:///tmp/premortem-admin-only-permissions.json \
    --set-as-default \
    --profile "$PROFILE" >/dev/null

else
  echo "Creating policy $POLICY_NAME."

  ADMIN_COGNITO_POLICY_ARN=$(aws iam create-policy \
    --policy-name "$POLICY_NAME" \
    --policy-document file:///tmp/premortem-admin-only-permissions.json \
    --profile "$PROFILE" --query 'Policy.Arn' --output text)
fi

aws iam attach-role-policy \
  --role-name premortem-admins-role \
  --policy-arn "$ADMIN_COGNITO_POLICY_ARN" \
  --profile "$PROFILE" 2>/dev/null || true  # no-op if already attached

echo "Attached: $ADMIN_COGNITO_POLICY_ARN -> premortem-admins-role"
echo "Admins must sign out and back in for this to take effect."