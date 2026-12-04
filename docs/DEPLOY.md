# Deploying

bandter runs as a single Cloud Run service. The same container answers for the apex
domain and the `login.`, `admin.` and `bestof.` sub-domains.

## Day to day

```bash
npm test && npm run test:e2e
npm run deploy                 # builds from the Dockerfile and deploys to Cloud Run
```

`npm run deploy` reads `.env.prod` (git-ignored; copy `.env.example`). If you changed
`firestore.rules` or `firestore.indexes.json`:

```bash
npx firebase deploy --only firestore --project <project-id>
```

## One-time setup for a new project

These are the steps that were used to create the production project. Replace `bandter`
with your project id and `bandter.org` with your domain.

1. **Project and APIs**

   ```bash
   gcloud projects create bandter
   gcloud billing projects link bandter --billing-account <ACCOUNT_ID>
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
     artifactregistry.googleapis.com firestore.googleapis.com firebase.googleapis.com \
     identitytoolkit.googleapis.com --project bandter
   ```

2. **Firebase and Firestore**

   Add Firebase to the project (Firebase console → *Add project* → pick the existing
   Google Cloud project), create a web app, and note its `apiKey` and `authDomain` for
   `.env.prod`. Then:

   ```bash
   gcloud firestore databases create --location=nam5 --project bandter
   npx firebase deploy --only firestore --project bandter
   ```

3. **Google sign-in**

   Firebase console → Authentication → Sign-in method → enable **Google**. Under
   Settings → Authorized domains, add `login.bandter.org`.

4. **Service account for the server**

   ```bash
   gcloud iam service-accounts create bandter-web --project bandter
   for role in roles/datastore.user roles/firebaseauth.admin; do
     gcloud projects add-iam-policy-binding bandter \
       --member serviceAccount:bandter-web@bandter.iam.gserviceaccount.com --role $role
   done
   ```

   If the first deploy fails with a `storage.objects.get` error, the project's default
   build account needs the builder role:

   ```bash
   gcloud projects add-iam-policy-binding bandter \
     --member serviceAccount:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com \
     --role roles/cloudbuild.builds.builder
   ```

5. **Bucket for fliers**

   ```bash
   gcloud storage buckets create gs://bandter-fliers --project bandter --location us-central1 \
     --uniform-bucket-level-access --public-access-prevention
   gcloud storage buckets add-iam-policy-binding gs://bandter-fliers \
     --member serviceAccount:bandter-web@bandter.iam.gserviceaccount.com --role roles/storage.objectAdmin
   ```

   Put the bucket's name in `.env.prod` as `FLIER_BUCKET`. It stays private; the server
   serves the files. Leave `FLIER_BUCKET` empty to run without flier uploads.

6. **First deploy**

   ```bash
   cp .env.example .env.prod   # fill it in
   npm run deploy
   ```

   The deploy asks Cloud Run to allow public access. If your Google Workspace
   organisation restricts sharing to its own domain, that step fails with
   "do not belong to a permitted customer"; make the service public this way instead:

   ```bash
   gcloud run services update bandter --region us-central1 --no-invoker-iam-check
   ```

7. **Domains**

   Verify the domain for your Google account, then map each host to the service:

   ```bash
   for host in bandter.org www.bandter.org login.bandter.org admin.bandter.org bestof.bandter.org; do
     gcloud beta run domain-mappings create --service bandter --domain $host --region us-central1
   done
   ```

   DNS: the apex gets the four `A` (and four `AAAA`) records the command prints; each
   sub-domain is a `CNAME` to `ghs.googlehosted.com.` Certificates are issued
   automatically and can take up to an hour the first time.

## Configuration

Everything is an environment variable; see `.env.example` for the list and what each
one means. `ADMIN_EMAILS` decides who can use the admin site.

## Operations

- **Logs:** `gcloud run services logs read bandter --region us-central1`
- **Backups:** Firestore point-in-time recovery and scheduled backups are off by
  default. Turn on a daily backup once there is content worth keeping:
  `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d`
- **Costs:** at small scale this fits in the Cloud Run and Firestore free tiers. The
  service scales to zero, so the first request after a quiet spell takes a second or two.
