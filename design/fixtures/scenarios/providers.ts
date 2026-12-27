export const providerTasks = {
  "import": {
    "provider": "github",
    "resource": "fractalsynapse/platfolio-starter-web",
    "subject": "Import and pull from GHCR",
    "submit": "Run reviewed build",
    "changes": [
      "Build the selected Compose source at v0.1.0.",
      "Read the pinned image from GHCR with a repository-scoped grant."
    ],
    "proof": "The source commit and image digest match the selected repository."
  },
  "oidc": {
    "provider": "github",
    "resource": "fractalsynapse/platfolio-starter-web",
    "subject": "Run GitHub Actions with workload identity",
    "submit": "Dispatch reviewed build",
    "changes": [
      "Dispatch the managed build workflow for staging.",
      "Accept the workload token only from the selected workflow and commit."
    ],
    "proof": "Workload identity and the exact GHCR image pull were verified."
  },
  "signin": {
    "provider": "github",
    "resource": "workbench.studio.example/auth/callback",
    "subject": "GitHub sign-in for Workbench",
    "submit": "Verify browser sign-in",
    "changes": [
      "Register the Workbench staging callback.",
      "Request identity and verified email only. Do not request repository access."
    ],
    "proof": "The signed-in user returned to Workbench staging with a verified address."
  },
  "registry": {
    "provider": "github",
    "resource": "ghcr.io/platfolio-fixtures/studio-web",
    "subject": "Pull a scoped image from GHCR",
    "submit": "Verify image pull",
    "changes": [
      "Limit package access to read-only for the selected image.",
      "Compare the registry digest with the approved deployment."
    ],
    "proof": "The runner pulled the exact approved image with read-only package access."
  },
  "railway": {
    "provider": "railway",
    "resource": "Starter Web · Staging",
    "subject": "Deploy to Railway",
    "submit": "Deploy to Railway",
    "changes": [
      "Deploy the approved web image to the staging project.",
      "Verify HTTPS and readiness without changing production."
    ],
    "proof": "The active image digest matches and the HTTPS check passed."
  },
  "bucket": {
    "provider": "cloudflare",
    "resource": "starter-web-staging",
    "subject": "Attach an R2 bucket",
    "submit": "Attach bucket",
    "changes": [
      "Give the staging service read and write access to this bucket only.",
      "Check the grant and read back an object through the application."
    ],
    "proof": "The application wrote and read back an object in starter-web-staging."
  },
  "server": {
    "provider": "server",
    "resource": "studio-node-01",
    "subject": "Deploy to a server over SSH",
    "submit": "Deploy worker",
    "changes": [
      "Confirm the SSH host fingerprint and select the worker placement.",
      "Pull the pinned worker image and start the service without a public port."
    ],
    "proof": "The server reports the expected digest and a healthy worker heartbeat."
  }
} as const;
export const providerScenarios = {
  'provider-import-review':{world:'spoke',task:'import',phase:'review'},
  'provider-import-blocked':{world:'spoke',task:'import',phase:'blocked'},
  'provider-import-verified':{world:'spoke',task:'import',phase:'verified'},
  'provider-oidc-review':{world:'spoke',task:'oidc',phase:'review'},
  'provider-oidc-verified':{world:'spoke',task:'oidc',phase:'verified'},
  'provider-oidc-observed':{world:'spoke',task:'oidc',phase:'observed'},
  'provider-signin-needed':{world:'spoke',task:'signin',phase:'needed'},
  'provider-signin-observed':{world:'spoke',task:'signin',phase:'observed'},
  'provider-signin-review':{world:'spoke',task:'signin',phase:'review'},
  'provider-signin-verified':{world:'spoke',task:'signin',phase:'verified'},
  'provider-registry-review':{world:'spoke',task:'registry',phase:'review'},
  'provider-registry-verified':{world:'spoke',task:'registry',phase:'verified'},
  'provider-railway-authorize':{world:'spoke',task:'railway',phase:'authorize'},
  'provider-railway-review':{world:'spoke',task:'railway',phase:'review'},
  'provider-railway-verified':{world:'spoke',task:'railway',phase:'verified'},
  'provider-railway-needed':{world:'spoke',task:'railway',phase:'needed'},
  'provider-railway-observed':{world:'spoke',task:'railway',phase:'observed'},
  'provider-bucket-needed':{world:'spoke',task:'bucket',phase:'needed'},
  'provider-bucket-review':{world:'spoke',task:'bucket',phase:'review'},
  'provider-bucket-verified':{world:'spoke',task:'bucket',phase:'verified'},
  'provider-bucket-progress':{world:'spoke',task:'bucket',phase:'progress'},
  'provider-bucket-observed':{world:'spoke',task:'bucket',phase:'observed'},
  'provider-server-needed':{world:'spoke',task:'server',phase:'needed'},
  'provider-server-authorize':{world:'spoke',task:'server',phase:'authorize'},
  'provider-server-review':{world:'spoke',task:'server',phase:'review'},
  'provider-server-verified':{world:'spoke',task:'server',phase:'verified'},
  'provider-server-observed':{world:'spoke',task:'server',phase:'observed'},
} as const;
