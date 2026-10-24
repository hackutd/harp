# Staging deployment from GitHub Actions

This is the operator runbook for Issue #185. Repository implementation does not
activate deployment. Until cutover, Cloud Build still deploys staging. Production
continues to use its release-tag Cloud Build trigger throughout this migration.

## Delivery contract

CI builds on every PR without cloud authentication or publication. On upstream
main, the repository variable `DEPLOY_STAGING_FROM_ACTIONS` must equal `true`
before CI authenticates and publishes its build. All six CI jobs must succeed
before the reusable deployment workflow can run.

The deployment job holds a per-environment/service lock, then checks remote main
HEAD before obtaining cloud credentials. Superseded runs skip, including old
reruns. GitHub's `queue: max` keeps a late obsolete run from replacing a newer
pending deployment. This is a bounded queue, not a promise to deploy every merge.
If current main fails checks, staging keeps its existing deployment.

The selected image is passed by digest. A unique revision is created without
traffic, checked for readiness and the requested digest-pinned image, and then
assigned 100% of traffic by revision name. Service state is checked after the
traffic update. Runtime env vars, secret references, service account, networking,
and scaling stay on Cloud Run. Failures leave the workflow red; there is no
automatic rollback. Inspect actual traffic after any failed operation.

The HEAD check is point-in-time: a new merge can arrive while an eligible deploy
is already running. The next eligible deploy follows it. Do not cancel a running
deployment to expedite a newer merge.

## 1. Inspect and record the actual staging configuration

Run these Bash commands in an authorized shell with gcloud, gh, and jq available.
Use an operator account with permission to inspect/configure the resources below.
Do not paste secret values into GitHub variables, logs, or this document.

```bash
set -euo pipefail
PROJECT=harp-489116
REGION=us-central1
REPO=hackutd/harp
SERVICE=harp-staging
TRIGGER_REGION=global
TRIGGER=harp-staging-us-central1
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')

gcloud builds triggers list --project="$PROJECT" --region="$TRIGGER_REGION" \
  --format='table(id,name,disabled,github.push.branch,github.push.tag)'
gcloud builds triggers describe "$TRIGGER" --project="$PROJECT" \
  --region="$TRIGGER_REGION" --format=json > staging-trigger-before.json
gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" \
  --format=export > staging-service-before.yaml
gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" \
  --format='yaml(spec.template.spec.serviceAccountName,spec.template.spec.containers[0].image,status.traffic)'
RUNTIME_SA=$(gcloud run services describe "$SERVICE" --project="$PROJECT" \
  --region="$REGION" --format='value(spec.template.spec.serviceAccountName)')
test -n "$RUNTIME_SA"
jq '{id,name,disabled,github,substitutions,build}' staging-trigger-before.json
```

Verify the trigger targets only main and `harp-staging`. Confirm its actual ID,
region, image repository, runtime identity, and every Docker build argument.
The trigger in the old issue description is not authoritative. Keep snapshots
outside the repository; service exports may contain sensitive runtime settings.

The only configurable Docker build argument currently declared is
`VITE_GOOGLE_AUTH_ENABLED` (default `true`). Resolve trigger substitutions and
record its effective `true` or `false` value. The new workflow deliberately
requires this setting before publication; it does not silently assume parity.
If the trigger passes other effective build inputs, reconcile them before cutover.

Set these values only after inspection:

```bash
AR_REPOSITORY=cloud-run-source-deploy
# Example from the original issue; replace if inspection shows a different path.
IMAGE_REPOSITORY=us-central1-docker.pkg.dev/harp-489116/cloud-run-source-deploy/harp/harp
GOOGLE_AUTH_ENABLED=true # replace with the verified effective trigger value
TRIGGER_ID=$(jq -er '.id' staging-trigger-before.json)
```

Images use `staging-<sha>-<run-id>-<attempt>` tags, separate from Cloud Build's SHA
tags, and deployment uses the build's `@sha256:...` output. This also prevents a
rerun from rewriting another run's traceability tag.

## 2. Prepare federation and a staging identity

These are reviewed setup commands for an operator, not commands run by CI.
Inspect existing pools/providers/accounts before creation; reuse only after
verifying their trust and permissions. If names already exist, inspect them and
adapt the commands rather than replacing a shared provider blindly.

```bash
POOL=github-staging
PROVIDER=harp-staging
SA_NAME=github-staging-deployer
DEPLOY_SA="${SA_NAME}@${PROJECT}.iam.gserviceaccount.com"

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com artifactregistry.googleapis.com run.googleapis.com \
  --project="$PROJECT"
gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" \
  --location=global --display-name='GitHub Actions'
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping='google.subject=assertion.sub,attribute.repository=assertion.repository' \
  --attribute-condition="assertion.repository=='hackutd/harp' && assertion.ref=='refs/heads/main' && assertion.event_name=='push' && (assertion.sub=='repo:hackutd/harp:ref:refs/heads/main' || assertion.sub=='repo:hackutd/harp:environment:staging')"
gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT" \
  --display-name='GitHub staging image publisher and deployer'

gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --project="$PROJECT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${REPO}"
gcloud artifacts repositories add-iam-policy-binding "$AR_REPOSITORY" \
  --project="$PROJECT" --location="$REGION" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/artifactregistry.writer
gcloud run services add-iam-policy-binding "$SERVICE" --project="$PROJECT" \
  --region="$REGION" --member="serviceAccount:${DEPLOY_SA}" --role=roles/run.developer
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --project="$PROJECT" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser

WIF_PROVIDER="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"
```

Use this dedicated staging pool so a weaker provider in a shared pool cannot
satisfy the repository principal-set binding. If reusing any pool, inspect every
provider in it: the binding applies across providers, not just the named one.

The same staging account publishes and deploys, matching the issue's single-account
setup. It has repository-scoped Artifact Registry write access, service-scoped
Cloud Run access, and act-as permission only on staging's runtime account. Do not
grant project-wide Cloud Run administration or access to production's runtime
identity. Cloud Run's own service agent must already be able to pull from the
chosen registry; verify that if changing image repositories.

The publisher's OIDC subject contains `ref:refs/heads/main`; deployment's contains
`environment:staging`. Both must retain the main-ref and upstream-repository
condition. The build job has OIDC capability but its auth step runs only on
enabled upstream main pushes; the provider independently rejects PR/fork claims.
The publisher requests an access token without writing a credential file. The
deployment job uses a short-lived credentials file; Docker excludes
`gha-creds-*.json` as additional protection.

## 3. Configure GitHub while deployment stays disabled

Create the `staging` environment without required reviewers. Restrict its allowed
deployment branches to main in GitHub settings. Keep the switch at repository
scope; environment variables are not available when the caller's job eligibility
is evaluated. Avoid duplicate environment variables shadowing this switch.

```bash
gh api --method PUT "repos/${REPO}/environments/staging" \
  --field 'deployment_branch_policy[protected_branches]=false' \
  --field 'deployment_branch_policy[custom_branch_policies]=true'
gh api --method POST "repos/${REPO}/environments/staging/deployment-branch-policies" \
  --field name=main --field type=branch

gh variable set DEPLOY_STAGING_FROM_ACTIONS --repo "$REPO" --body false
gh variable set STAGING_IMAGE_REPOSITORY --repo "$REPO" --body "$IMAGE_REPOSITORY"
gh variable set STAGING_VITE_GOOGLE_AUTH_ENABLED --repo "$REPO" --body "$GOOGLE_AUTH_ENABLED"
gh variable set STAGING_GCP_WIF_PROVIDER --repo "$REPO" --body "$WIF_PROVIDER"
gh variable set STAGING_GCP_PUBLISH_SA --repo "$REPO" --body "$DEPLOY_SA"

gh variable set GCP_PROJECT_ID --repo "$REPO" --env staging --body "$PROJECT"
gh variable set GCP_REGION --repo "$REPO" --env staging --body "$REGION"
gh variable set GCP_WIF_PROVIDER --repo "$REPO" --env staging --body "$WIF_PROVIDER"
gh variable set GCP_DEPLOY_SA --repo "$REPO" --env staging --body "$DEPLOY_SA"
```

Publishing uses repository variables because its build job does not enter a
deployment environment on PRs. Deployment obtains configuration from the selected
environment. These values are identifiers/configuration, not service-account keys.

Merge the workflow change with the switch disabled. Verify PR and main builds
still run, no cloud auth/publish/deploy occurs, and Cloud Build still owns staging.

## 4. Cut over staging

Disable the verified staging trigger, then drain/cancel any builds it already
started. Disabling the trigger alone does not stop running builds. Leave the
production trigger unchanged. The REST PATCH updates only `disabled` and retains
the inline build definition.

```bash
TRIGGER_URL="https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/locations/${TRIGGER_REGION}/triggers/${TRIGGER_ID}"
curl --fail-with-body --silent --show-error --request PATCH \
  --header "Authorization: Bearer $(gcloud auth print-access-token)" \
  --header 'Content-Type: application/json' \
  --data '{"disabled":true}' "${TRIGGER_URL}?projectId=${PROJECT}&triggerId=${TRIGGER_ID}&updateMask=disabled"
gcloud builds list --project="$PROJECT" --region="$TRIGGER_REGION" \
  --filter="buildTriggerId=${TRIGGER_ID} AND (status=QUEUED OR status=WORKING OR status=PENDING)" \
  --format='table(id,status,createTime)'
# For each listed build, cancel it or wait for terminal status, then list again:
# gcloud builds cancel BUILD_ID --project="$PROJECT" --region="$TRIGGER_REGION"
```

Once no old staging build can deploy:

```bash
gh variable set DEPLOY_STAGING_FROM_ACTIONS --repo "$REPO" --body true
MAIN_SHA=$(gh api "repos/${REPO}/git/ref/heads/main" --jq '.object.sha')
gh run list --repo "$REPO" --workflow audit.yaml --branch main --event push \
  --commit "$MAIN_SHA" --json databaseId,headSha,status,conclusion
# Choose the run for this exact SHA; rerun ALL jobs, not only failed jobs:
# gh run rerun RUN_ID --repo "$REPO"
# gh run watch RUN_ID --repo "$REPO" --exit-status
```

Rerun a current-main push run containing the new workflow, or merge a new commit.
There is intentionally no manual deployment bypass. Check the summary for the
published digest and exact revision, then inspect Cloud Run:

```bash
gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" \
  --format='yaml(status.conditions,status.latestReadyRevisionName,status.traffic)'
# Use the exact revision printed by Actions:
# gcloud run revisions describe REVISION --project="$PROJECT" --region="$REGION" \
#   --format='yaml(spec.containers[0].image,status.conditions,status.imageDigest)'
```

Confirm the intended image is ready and receives 100% of traffic. Compare runtime
configuration with the pre-cutover snapshot and test the UI manually. The public
staging hostname is behind Cloudflare Access and the health endpoint needs Basic
auth, so CI does not acquire extra application credentials for a smoke test.

## 5. Back out

```bash
gh variable set DEPLOY_STAGING_FROM_ACTIONS --repo "$REPO" --body false
gh run list --repo "$REPO" --workflow audit.yaml --branch main \
  --json databaseId,status,headSha
# Cancel queued/in-flight eligible runs by ID and watch them reach terminal state:
# gh run cancel RUN_ID --repo "$REPO"
```

Changing a variable does not revoke an already-running job or its credentials.
Confirm no Actions deployment or outstanding Cloud Run update can complete later.
Inspect traffic if cancellation interrupted a deployment. Only then re-enable the
old trigger and explicitly deploy current main if needed:

```bash
curl --fail-with-body --silent --show-error --request PATCH \
  --header "Authorization: Bearer $(gcloud auth print-access-token)" \
  --header 'Content-Type: application/json' \
  --data '{"disabled":false}' "${TRIGGER_URL}?projectId=${PROJECT}&triggerId=${TRIGGER_ID}&updateMask=disabled"
gcloud builds triggers run "$TRIGGER_ID" --project="$PROJECT" \
  --region="$TRIGGER_REGION" --branch=main
```

Verify readiness and traffic again. Enabling a trigger does not replay previous
pushes. Retain the disabled trigger for roughly one week after a successful
cutover; deletion is a separate reviewed operator action.

## Verification and future production migration

Before activation, validate both workflows with actionlint and inspect that all
six success results gate the caller. Actionlint v1.7.12 predates GitHub's
`concurrency.queue` support; use the narrow compatibility exception below until
the validator supports it, while retaining all other workflow and ShellCheck checks:

```bash
actionlint -ignore 'unexpected key.*queue.*for.*concurrency.*section'
```

In staging, exercise a current-main success,
a failed/cancelled prerequisite, overlapping runs, an old rerun, and a newer
failing main followed by an older successful run. In the last two cases, the
older run must skip. These cloud scenarios remain cutover checks until federation
and the staging switch are configured.

Future production migration can reuse the service/environment/image interface,
but must add tag eligibility, its own switch/identity/trust, and a release-image
publication policy. The exact release commit must be built: it includes the
version bump. Main-HEAD eligibility must not be reused for release tags. No
production caller, credentials, or trigger changes are introduced here.

References: [GitHub concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency),
[Google federation setup](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines),
[Cloud Run deployment action](https://github.com/google-github-actions/deploy-cloudrun),
[Cloud Build trigger PATCH](https://docs.cloud.google.com/build/docs/api/reference/rest/v1/projects.locations.triggers/patch).
