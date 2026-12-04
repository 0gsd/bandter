#!/usr/bin/env bash
# Deploy bandter to Cloud Run. Reads settings from .env.prod (see .env.example).
# One-time project setup is described in docs/DEPLOY.md.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env.prod ]]; then
  echo "Missing .env.prod — copy .env.example and fill it in." >&2
  exit 1
fi
set -a; source .env.prod; set +a

REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-bandter}"
SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-bandter-web@${GOOGLE_CLOUD_PROJECT}.iam.gserviceaccount.com}"

# "^|^" switches gcloud's list separator to "|", so ADMIN_EMAILS can contain commas.
ENV_VARS="^|^BASE_DOMAIN=${BASE_DOMAIN}"
ENV_VARS+="|COOKIE_DOMAIN=${COOKIE_DOMAIN}"
ENV_VARS+="|GOOGLE_CLOUD_PROJECT=${GOOGLE_CLOUD_PROJECT}"
ENV_VARS+="|ADMIN_EMAILS=${ADMIN_EMAILS}"
ENV_VARS+="|FIREBASE_API_KEY=${FIREBASE_API_KEY}"
ENV_VARS+="|FIREBASE_AUTH_DOMAIN=${FIREBASE_AUTH_DOMAIN}"
ENV_VARS+="|COOKIE_SECRET=${COOKIE_SECRET:-}"
ENV_VARS+="|FLIER_BUCKET=${FLIER_BUCKET:-}"

gcloud run deploy "$SERVICE" \
  --project "$GOOGLE_CLOUD_PROJECT" \
  --region "$REGION" \
  --source . \
  --service-account "$SERVICE_ACCOUNT" \
  --allow-unauthenticated \
  --memory 1Gi \
  --max-instances 4 \
  --set-env-vars "$ENV_VARS"

echo
echo "Deployed. If you changed firestore.rules or firestore.indexes.json, also run:"
echo "  npx firebase deploy --only firestore --project $GOOGLE_CLOUD_PROJECT"
