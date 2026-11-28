#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — update the Cognito invite email template
#
# Your backend is already deployed, so this patches the existing User Pool
# in place (same idea as update-admin-permissions.sh) instead of requiring
# a full redeploy. Run it once; it's safe to re-run any time you want to
# tweak the wording.
#
# Requires: PREMORTEM_USER_POOL_ID env var.
#   export PREMORTEM_USER_POOL_ID=eu-north-1_NzYdYNedI
#   ./update-invite-email.sh
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"
USER_POOL_ID="${PREMORTEM_USER_POOL_ID:?Set PREMORTEM_USER_POOL_ID first — e.g. export PREMORTEM_USER_POOL_ID=eu-north-1_NzYdYNedI}"

echo "== Updating invite email template on User Pool: $USER_POOL_ID =="

cat > /tmp/premortem-admin-create-user-config.json <<'EOF'
{
  "AllowAdminCreateUserOnly": true,
  "InviteMessageTemplate": {
    "EmailSubject": "You've been added to a project on The Progress Machine",
    "EmailMessage": "Hi,\n\nAn admin has added you to a project on The Progress Machine, a tool for capturing every team member's perspective before a project kicks off.\n\nYour login email: {username}\nYour temporary password: {####}\n\nSign in here: https://ddtjdnewu50ts.cloudfront.net\n\nYou'll be asked to set your own password the first time you log in.\n\n— The Progress Machine"
  }
}
EOF

aws cognito-idp update-user-pool \
  --user-pool-id "$USER_POOL_ID" \
  --admin-create-user-config file:///tmp/premortem-admin-create-user-config.json \
  --region "$REGION" --profile "$PROFILE"

echo "Done. Only NEW invites sent after this point use the updated wording —"
echo "anyone already invited keeps the email they already got (or you can"
echo "delete + re-invite them from the Admin page to resend)."
