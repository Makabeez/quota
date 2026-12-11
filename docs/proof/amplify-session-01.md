# Amplify session 01 — initial frontend deploy

Deployed the existing Vite + React + TypeScript app to AWS Amplify Gen 3 on the free Basic plan in `us-east-1`, app name `quota`. Frontend only; the Postgres backend and sign-in come in a later step.

- AWS account: `8449****1689`
- Region: `us-east-1`
- Plan: Basic (free, default)
- Environment: `preview`
- Preview URL: https://preview-2t3u--quota.amplify.app

## Commands

### 1. Verify AWS credentials and region

```
aws sts get-caller-identity
aws amplifygen3 app list --region us-east-1
```

`get-caller-identity` confirmed the active IAM identity (account `8449****1689`). `app list` confirmed Amplify Gen 3 credentials work and that no apps existed yet in this account/region.

### 2. Create the Amplify Gen 3 app

```
aws amplifygen3 create --name quota --region us-east-1
```

Created the cloud app `quota`, provisioned its IAM role, and wrote `amplify.jsonc` in the repo root. The CLI detected Vite and wrote `deploy.install = "npm ci"`, `deploy.build = "npm run build"`, `deploy.output_directory = "dist"`. Two environments were created: `preview` (default) and `production`. No files under `src/` were modified; `.gitignore` was not changed (Vite's output is `dist`, not `.amplify`, so the CLI had no reason to add an ignore).

### 3. Deploy the frontend to the preview environment

```
aws amplifygen3 deploy --region us-east-1
```

Uploaded the source, ran `npm ci` and `npm run build` on the build service (Node.js 24), published `dist/`, and returned preview deployment `lx7lgzdrba`. Total deploy time ~8.7 s. The CLI printed the preview URL and ran its own built-in 200 check against it.

### 4. Independently verify the preview URL returns HTTP 200

```
curl -sI https://preview-2t3u--quota.amplify.app
```

Response: `HTTP/2 200`, served by CloudFront (`server: CloudFront`, `x-amplify-cache: Hit`, `content-type: text/html`, `strict-transport-security: max-age=47304000`). Verified 2026-12-11.

## Files changed

- `amplify.jsonc` — new, written by `aws amplifygen3 create`.
- `docs/proof/amplify-session-01.md` — this file.

Nothing under `src/` was touched. `aws amplifygen3 local run` was not executed (Docker is not yet available in WSL on this machine).

## Next steps

- Connect the GitHub repo so pushes auto-deploy: `aws amplifygen3 app edit --git . --git-branch main`.
- When ready for the backend: `aws amplifygen3 local init --type fullstack` (needs Docker/Finch), then add a Postgres schema and sign-in.
- Production deploy (`aws amplifygen3 deploy -e production`) only after explicit approval.
