#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Premortem — frontend deploy (S3 + CloudFront)
#
# First run: creates a private S3 bucket + CloudFront distribution (Origin
# Access Control — the bucket itself stays private; only CloudFront can
# read it — plus SPA-friendly error handling so react-router's client-side
# routes work on refresh/direct link), builds the app, uploads it, and
# prints a stage URL.
#
# Every run after that: reuses the same bucket/distribution, just rebuilds,
# re-uploads, and invalidates the CloudFront cache. Re-run this any time
# you ship a frontend change.
#
# State (bucket name + distribution id) is cached in .frontend-deploy-state
# next to this script. Delete that file if you want a fresh bucket/distribution.
#
# Requires:
#   - AWS CLI v2 configured, Node/npm
#   - deploy-aws-backend.sh already run (this script only handles hosting,
#     not DynamoDB/Cognito)
#   - .env.local (or .env.production) already has VITE_AWS_REGION,
#     VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID,
#     VITE_COGNITO_IDENTITY_POOL_ID set — Vite bakes these into the build
#     at build time, so they must be correct BEFORE you run this.
#   - VITE_AWS_ACCESS_KEY_ID / VITE_AWS_SECRET_ACCESS_KEY should be REMOVED
#     from .env.local once the app is on the Cognito login flow — leaving
#     them in does nothing for the deployed build (it no longer reads
#     them) but there's no reason to keep a live static key lying around.
# ============================================================================

REGION="eu-north-1"
PROFILE="${AWS_PROFILE:-default}"
STATE_FILE="$(cd "$(dirname "$0")" && pwd)/.frontend-deploy-state"
DIST_DIR="dist"

echo "== 0. Sanity check =="
aws sts get-caller-identity --region "$REGION" --profile "$PROFILE" >/dev/null
ACCOUNT_ID=$(aws sts get-caller-identity --profile "$PROFILE" --query 'Account' --output text)

if [[ -f "$STATE_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$STATE_FILE"
  echo "Reusing existing bucket ($BUCKET_NAME) and distribution ($DISTRIBUTION_ID)."
else
  BUCKET_NAME="premortem-frontend-${ACCOUNT_ID}"
  echo "== 1. Creating S3 bucket: $BUCKET_NAME =="

  if [[ "$REGION" == "us-east-1" ]]; then
    aws s3api create-bucket --bucket "$BUCKET_NAME" --region "$REGION" --profile "$PROFILE" >/dev/null
  else
    aws s3api create-bucket --bucket "$BUCKET_NAME" --region "$REGION" \
      --create-bucket-configuration LocationConstraint="$REGION" --profile "$PROFILE" >/dev/null
  fi

  aws s3api put-public-access-block --bucket "$BUCKET_NAME" --profile "$PROFILE" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

  echo "== 2. Creating CloudFront Origin Access Control =="
  OAC_ID=$(aws cloudfront create-origin-access-control \
    --origin-access-control-config '{
      "Name": "premortem-frontend-oac",
      "SigningProtocol": "sigv4",
      "SigningBehavior": "always",
      "OriginAccessControlOriginType": "s3"
    }' \
    --profile "$PROFILE" --query 'OriginAccessControl.Id' --output text)

  echo "== 3. Creating CloudFront distribution =="
  BUCKET_DOMAIN="${BUCKET_NAME}.s3.${REGION}.amazonaws.com"

  cat > /tmp/premortem-cf-config.json <<EOF
{
  "CallerReference": "premortem-$(date +%s)",
  "Comment": "Premortem frontend (MVP stage)",
  "Enabled": true,
  "DefaultRootObject": "index.html",
  "Origins": {
    "Quantity": 1,
    "Items": [
      {
        "Id": "premortem-s3-origin",
        "DomainName": "$BUCKET_DOMAIN",
        "OriginAccessControlId": "$OAC_ID",
        "S3OriginConfig": { "OriginAccessIdentity": "" }
      }
    ]
  },
  "DefaultCacheBehavior": {
    "TargetOriginId": "premortem-s3-origin",
    "ViewerProtocolPolicy": "redirect-to-https",
    "AllowedMethods": {
      "Quantity": 2,
      "Items": ["GET", "HEAD"],
      "CachedMethods": { "Quantity": 2, "Items": ["GET", "HEAD"] }
    },
    "Compress": true,
    "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6"
  },
  "CustomErrorResponses": {
    "Quantity": 2,
    "Items": [
      { "ErrorCode": 403, "ResponseCode": "200", "ResponsePagePath": "/index.html", "ErrorCachingMinTTL": 10 },
      { "ErrorCode": 404, "ResponseCode": "200", "ResponsePagePath": "/index.html", "ErrorCachingMinTTL": 10 }
    ]
  },
  "PriceClass": "PriceClass_100"
}
EOF

  read -r DISTRIBUTION_ID DISTRIBUTION_ARN CF_DOMAIN <<< "$(aws cloudfront create-distribution \
    --distribution-config file:///tmp/premortem-cf-config.json \
    --profile "$PROFILE" \
    --query '[Distribution.Id, Distribution.ARN, Distribution.DomainName]' \
    --output text)"

  echo "== 4. Allowing this distribution to read the bucket =="
  cat > /tmp/premortem-bucket-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowCloudFrontOAC",
      "Effect": "Allow",
      "Principal": { "Service": "cloudfront.amazonaws.com" },
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::${BUCKET_NAME}/*",
      "Condition": { "StringEquals": { "AWS:SourceArn": "$DISTRIBUTION_ARN" } }
    }
  ]
}
EOF
  aws s3api put-bucket-policy --bucket "$BUCKET_NAME" --policy file:///tmp/premortem-bucket-policy.json --profile "$PROFILE"

  cat > "$STATE_FILE" <<EOF
BUCKET_NAME=$BUCKET_NAME
DISTRIBUTION_ID=$DISTRIBUTION_ID
CF_DOMAIN=$CF_DOMAIN
EOF

  echo "Bucket:       $BUCKET_NAME"
  echo "Distribution: $DISTRIBUTION_ID"
  echo "Stage URL (won't serve until the distribution finishes deploying — usually 5-15 min the first time): https://$CF_DOMAIN"
fi

echo "== 5. Building the app =="
echo "   (make sure .env.local has the VITE_COGNITO_* values before this step —"
echo "    Vite bakes them into the build, they can't be changed afterward.)"
npm run build

echo "== 6. Uploading to S3 =="
aws s3 sync "$DIST_DIR/" "s3://${BUCKET_NAME}/" --delete --profile "$PROFILE"

echo "== 7. Invalidating CloudFront cache =="
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths "/*" --profile "$PROFILE" >/dev/null

echo ""
echo "============================================================"
echo " Deployed."
echo " URL: https://${CF_DOMAIN}"
echo "============================================================"