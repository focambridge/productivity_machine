#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — AWS backend bootstrap
#
# Creates, in order:
#   1. DynamoDB tables `premortem` and `premortem_roles` — same key schema
#      the app already expects, but empty.
#   2. A Cognito User Pool + app client (admin-provisioned users only, no
#      public sign-up). Two custom attributes — custom:project_id and
#      custom:role_id — are declared on the pool. Every non-admin user is
#      permanently tied to exactly one project + one role (per your one
#      user/one role rule); these attributes are how that assignment is
#      recorded on the account itself, so the app can route straight to
#      the right role's Inputs view on login without an extra DB lookup.
#      Admin accounts leave these blank — they aren't scoped to one role.
#   3. Two Cognito groups: Admins and Users.
#   4. A Cognito Identity Pool with TWO separate IAM roles, one per group,
#      wired up by a role-mapping rule on `cognito:groups`. Both roles get
#      identical permissions for now — that split is deliberate, so that
#      when you're ready to restrict the Users role, you only ever edit
#      `premortem-users-policy` and Admins is untouched.
#   5. One or more initial admin users, added to the Admins group.
#
# Run it top to bottom:
#   chmod +x deploy-aws-backend.sh
#   ./deploy-aws-backend.sh
#
# Requires: AWS CLI v2, already configured (`aws configure`) with
# credentials that can create DynamoDB tables, Cognito pools, and IAM
# roles/policies in this account.
#
# NOT done by this script (deliberately — backend only, per your answer):
#   - Hosting the built frontend anywhere.
#   - Wiring the React app to actually use Cognito for login and to fetch
#     temporary credentials from the Identity Pool. Today the app uses a
#     static IAM access key/secret from .env.local — that keeps working
#     against these new empty tables for now, but it means your AWS
#     secret key ships inside the browser bundle, which is a real
#     exposure. Once you're ready, the follow-up is: add a login screen,
#     swap the DynamoDBClient/BedrockRuntimeClient credentials to
#     `fromCognitoIdentityPool(...)` from @aws-sdk/credential-providers,
#     and delete the static access key from .env.local and IAM.
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"     # override: AWS_PROFILE=myprofile ./deploy-aws-backend.sh

# Edit this before running — these people get the Admins group.
ADMIN_EMAILS=(
  "francis.oconnor@cambridge.org"
  # "second-admin@example.com"
)

echo "== 0. Sanity check =="
aws sts get-caller-identity --region "$REGION" --profile "$PROFILE" >/dev/null
ACCOUNT_ID=$(aws sts get-caller-identity --profile "$PROFILE" --query 'Account' --output text)
echo "Account: $ACCOUNT_ID | Region: $REGION | Profile: $PROFILE"


# ----------------------------------------------------------------------------
# 1. DynamoDB tables — empty, same schema the code in src/context/*.js expects
# ----------------------------------------------------------------------------
echo "== 1. Creating DynamoDB tables =="

aws dynamodb create-table \
  --table-name premortem \
  --attribute-definitions \
      AttributeName=project_id,AttributeType=S \
      AttributeName=iteration,AttributeType=N \
  --key-schema \
      AttributeName=project_id,KeyType=HASH \
      AttributeName=iteration,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --region "$REGION" --profile "$PROFILE" \
  --query 'TableDescription.TableName' --output text

aws dynamodb create-table \
  --table-name premortem_roles \
  --attribute-definitions \
      AttributeName=project_id,AttributeType=S \
      AttributeName=id,AttributeType=S \
  --key-schema \
      AttributeName=project_id,KeyType=HASH \
      AttributeName=id,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --region "$REGION" --profile "$PROFILE" \
  --query 'TableDescription.TableName' --output text

echo "Waiting for tables to become active…"
aws dynamodb wait table-exists --table-name premortem        --region "$REGION" --profile "$PROFILE"
aws dynamodb wait table-exists --table-name premortem_roles  --region "$REGION" --profile "$PROFILE"
echo "Tables active: premortem, premortem_roles (both empty)"


# ----------------------------------------------------------------------------
# 2. Cognito User Pool + app client
# ----------------------------------------------------------------------------
echo "== 2. Creating Cognito User Pool =="

cat > /tmp/premortem-admin-create-user-config.json <<'EOF'
{
  "AllowAdminCreateUserOnly": true,
  "InviteMessageTemplate": {
    "EmailSubject": "You've been added to a project on The Progress Machine",
    "EmailMessage": "Hi,\n\nAn admin has added you to a project on The Progress Machine, a tool for capturing every team member's perspective before a project kicks off.\n\nYour login email: {username}\nYour temporary password: {####}\n\nSign in here: https://ddtjdnewu50ts.cloudfront.net\n\nYou'll be asked to set your own password the first time you log in.\n\n— The Progress Machine"
  }
}
EOF

USER_POOL_ID=$(aws cognito-idp create-user-pool \
  --pool-name "premortem-users" \
  --username-attributes email \
  --auto-verified-attributes email \
  --policies '{"PasswordPolicy":{"MinimumLength":10,"RequireUppercase":true,"RequireLowercase":true,"RequireNumbers":true,"RequireSymbols":false}}' \
  --admin-create-user-config file:///tmp/premortem-admin-create-user-config.json \
  --schema '[
      {"Name":"project_id","AttributeDataType":"String","Mutable":true,"Required":false},
      {"Name":"role_id","AttributeDataType":"String","Mutable":true,"Required":false}
    ]' \
  --region "$REGION" --profile "$PROFILE" \
  --query 'UserPool.Id' --output text)
echo "User Pool ID: $USER_POOL_ID"

APP_CLIENT_ID=$(aws cognito-idp create-user-pool-client \
  --user-pool-id "$USER_POOL_ID" \
  --client-name "premortem-web" \
  --no-generate-secret \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_USER_SRP_AUTH ALLOW_REFRESH_TOKEN_AUTH \
  --read-attributes email email_verified custom:project_id custom:role_id \
  --write-attributes email custom:project_id custom:role_id \
  --region "$REGION" --profile "$PROFILE" \
  --query 'UserPoolClient.ClientId' --output text)
echo "App Client ID: $APP_CLIENT_ID"


# ----------------------------------------------------------------------------
# 3. Groups: Admins (full access) / Users (default, to be restricted later)
# ----------------------------------------------------------------------------
echo "== 3. Creating groups =="

aws cognito-idp create-group \
  --user-pool-id "$USER_POOL_ID" --group-name Admins \
  --description "Full access" --precedence 0 \
  --region "$REGION" --profile "$PROFILE" >/dev/null

aws cognito-idp create-group \
  --user-pool-id "$USER_POOL_ID" --group-name Users \
  --description "Standard access — restrictions TBD" --precedence 10 \
  --region "$REGION" --profile "$PROFILE" >/dev/null

echo "Groups created: Admins, Users"


# ----------------------------------------------------------------------------
# 4. Identity Pool + two IAM roles, mapped by Cognito group
# ----------------------------------------------------------------------------
echo "== 4. Creating Identity Pool =="

IDENTITY_POOL_ID=$(aws cognito-identity create-identity-pool \
  --identity-pool-name "premortem_identity_pool" \
  --no-allow-unauthenticated-identities \
  --cognito-identity-providers "ProviderName=cognito-idp.$REGION.amazonaws.com/$USER_POOL_ID,ClientId=$APP_CLIENT_ID,ServerSideTokenCheck=true" \
  --region "$REGION" --profile "$PROFILE" \
  --query 'IdentityPoolId' --output text)
echo "Identity Pool ID: $IDENTITY_POOL_ID"

echo "-- Trust policy (both roles assumable only via this Identity Pool) --"
cat > /tmp/premortem-trust-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Federated": "cognito-identity.amazonaws.com" },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": { "cognito-identity.amazonaws.com:aud": "$IDENTITY_POOL_ID" },
        "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": "authenticated" }
      }
    }
  ]
}
EOF

USER_ROLE_ARN=$(aws iam create-role \
  --role-name premortem-users-role \
  --assume-role-policy-document file:///tmp/premortem-trust-policy.json \
  --profile "$PROFILE" --query 'Role.Arn' --output text)

ADMIN_ROLE_ARN=$(aws iam create-role \
  --role-name premortem-admins-role \
  --assume-role-policy-document file:///tmp/premortem-trust-policy.json \
  --profile "$PROFILE" --query 'Role.Arn' --output text)

echo "Users role:  $USER_ROLE_ARN"
echo "Admins role: $ADMIN_ROLE_ARN"

echo "-- Permissions --"
# Both roles get the same DynamoDB + Bedrock access — that's the app's core
# functionality, needed by admins and role-users alike.
cat > /tmp/premortem-app-permissions.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DynamoDBAccess",
      "Effect": "Allow",
      "Action": [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:Query",
        "dynamodb:Scan",
        "dynamodb:BatchWriteItem"
      ],
      "Resource": [
        "arn:aws:dynamodb:$REGION:$ACCOUNT_ID:table/premortem",
        "arn:aws:dynamodb:$REGION:$ACCOUNT_ID:table/premortem_roles"
      ]
    },
    {
      "Sid": "BedrockInvoke",
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel"],
      "Resource": "*"
    }
  ]
}
EOF

# Admins ALSO get scoped Cognito admin permissions, restricted to this one
# User Pool — this is what lets the Admin page invite a person by email when
# a role is added, straight from the browser. IAM can't restrict *which*
# group AdminAddUserToGroup adds someone to, so this is a real trust
# extension: an admin session can technically create other admins too. Since
# only people already fully trusted as admins get this credential in the
# first place (same as their existing full DynamoDB access), that's an
# accepted trade-off, not a new boundary.
cat > /tmp/premortem-admin-only-permissions.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "CognitoAdminInvite",
      "Effect": "Allow",
      "Action": [
        "cognito-idp:AdminCreateUser",
        "cognito-idp:AdminAddUserToGroup",
        "cognito-idp:AdminUpdateUserAttributes",
        "cognito-idp:AdminGetUser"
      ],
      "Resource": "arn:aws:cognito-idp:$REGION:$ACCOUNT_ID:userpool/$USER_POOL_ID"
    }
  ]
}
EOF

USER_POLICY_ARN=$(aws iam create-policy \
  --policy-name premortem-users-policy \
  --policy-document file:///tmp/premortem-app-permissions.json \
  --profile "$PROFILE" --query 'Policy.Arn' --output text)

ADMIN_POLICY_ARN=$(aws iam create-policy \
  --policy-name premortem-admins-policy \
  --policy-document file:///tmp/premortem-app-permissions.json \
  --profile "$PROFILE" --query 'Policy.Arn' --output text)

ADMIN_COGNITO_POLICY_ARN=$(aws iam create-policy \
  --policy-name premortem-admins-cognito-policy \
  --policy-document file:///tmp/premortem-admin-only-permissions.json \
  --profile "$PROFILE" --query 'Policy.Arn' --output text)

aws iam attach-role-policy --role-name premortem-admins-role --policy-arn "$ADMIN_COGNITO_POLICY_ARN" --profile "$PROFILE"

aws iam attach-role-policy --role-name premortem-users-role  --policy-arn "$USER_POLICY_ARN"  --profile "$PROFILE"
aws iam attach-role-policy --role-name premortem-admins-role --policy-arn "$ADMIN_POLICY_ARN" --profile "$PROFILE"

echo "-- Wiring Identity Pool role mapping (cognito:groups contains Admins → admin role) --"
cat > /tmp/premortem-role-mappings.json <<EOF
{
  "cognito-idp.$REGION.amazonaws.com/$USER_POOL_ID:$APP_CLIENT_ID": {
    "Type": "Rules",
    "AmbiguousRoleResolution": "AuthenticatedRole",
    "RulesConfiguration": {
      "Rules": [
        {
          "Claim": "cognito:groups",
          "MatchType": "Contains",
          "Value": "Admins",
          "RoleARN": "$ADMIN_ROLE_ARN"
        }
      ]
    }
  }
}
EOF

aws cognito-identity set-identity-pool-roles \
  --identity-pool-id "$IDENTITY_POOL_ID" \
  --roles "authenticated=$USER_ROLE_ARN" \
  --role-mappings file:///tmp/premortem-role-mappings.json \
  --region "$REGION" --profile "$PROFILE"

echo "Identity Pool role mapping set."


# ----------------------------------------------------------------------------
# 5. Initial admin user(s)
# ----------------------------------------------------------------------------
echo "== 5. Creating admin user(s) =="

for EMAIL in "${ADMIN_EMAILS[@]}"; do
  aws cognito-idp admin-create-user \
    --user-pool-id "$USER_POOL_ID" \
    --username "$EMAIL" \
    --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
    --message-action SUPPRESS \
    --region "$REGION" --profile "$PROFILE" >/dev/null

  TEMP_PASSWORD="Syn$(openssl rand -hex 4)!Aa1"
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

  echo "Admin created: $EMAIL | password: $TEMP_PASSWORD  (record this now — it isn't shown again; there's no forced-reset flow wired up yet since there's no login screen in the app yet)"
done


# ----------------------------------------------------------------------------
# Summary
# ----------------------------------------------------------------------------
echo ""
echo "============================================================"
echo " Done. Backend resources created:"
echo "   DynamoDB tables:   premortem, premortem_roles (empty)"
echo "   User Pool ID:      $USER_POOL_ID"
echo "   App Client ID:     $APP_CLIENT_ID"
echo "   Identity Pool ID:  $IDENTITY_POOL_ID"
echo "   Users role ARN:    $USER_ROLE_ARN"
echo "   Admins role ARN:   $ADMIN_ROLE_ARN"
echo "   Admins Cognito policy ARN: $ADMIN_COGNITO_POLICY_ARN"
echo "============================================================"
echo ""
echo "Add to .env.local (and remove VITE_AWS_ACCESS_KEY_ID / VITE_AWS_SECRET_ACCESS_KEY"
echo "once the app is wired to Cognito — see note at top of this script):"
echo ""
echo "VITE_AWS_REGION=$REGION"
echo "VITE_COGNITO_USER_POOL_ID=$USER_POOL_ID"
echo "VITE_COGNITO_CLIENT_ID=$APP_CLIENT_ID"
echo "VITE_COGNITO_IDENTITY_POOL_ID=$IDENTITY_POOL_ID"
echo ""
echo "To create non-admin users (one project + one role each), use add-role-user.sh:"
echo "  export PREMORTEM_USER_POOL_ID=$USER_POOL_ID"
echo "  ./add-role-user.sh someone@example.com P_abc123 eng"