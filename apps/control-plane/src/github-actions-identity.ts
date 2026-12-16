import { createRemoteJWKSet, customFetch, decodeJwt, jwtVerify } from 'jose';

const issuer = 'https://token.actions.githubusercontent.com';

export function githubActionsIdentity(request: typeof fetch = (input, init) => fetch(input, init)) {
  const keys = createRemoteJWKSet(new URL('/.well-known/jwks', issuer), { [customFetch]: request });
  return {
    async verify(token: string, audience?: string) {
      if (!token || token.length > 12_000) return;
      try {
        const { payload } = await jwtVerify(token, keys, {
          issuer, ...(audience ? { audience } : {}), algorithms: ['RS256'], requiredClaims: ['exp', 'iat'], maxTokenAge: '10m',
        });
        return payload;
      } catch { return; }
    },
  };
}

type WorkflowIdentity = { repositoryId: string; repo: string; workflow: string; commit: string; ref?: string };

export function matchesGithubWorkflow(claims: Record<string, unknown>, intent: WorkflowIdentity) {
  const ref = intent.ref ?? claims.ref;
  const validKind = typeof ref === 'string' && (ref.startsWith('refs/heads/') ||
    intent.ref !== undefined && ref.startsWith('refs/tags/'));
  return validKind && claims.ref === ref &&
    claims.repository_id === intent.repositoryId && claims.repository === intent.repo &&
    claims.sha === intent.commit && claims.workflow_sha === intent.commit &&
    claims.workflow_ref === intent.repo + '/.github/workflows/' + intent.workflow + '@' + ref &&
    claims.event_name === 'workflow_dispatch';
}

export function githubBuildAssignment(endpoint: string, audience: string) {
  const prefix = endpoint + '#';
  if (!audience.startsWith(prefix)) return;
  const match = /^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})-([1-9][0-9]{0,3})$/.exec(audience.slice(prefix.length));
  if (match && Number(match[2]) <= 1000) return { buildId: match[1]!, attempt: Number(match[2]) };
}

export function githubBuildTokenAssignment(endpoint: string, token: string) {
  if (token.length > 12_000) return;
  try {
    const { aud } = decodeJwt(token);
    const assignment = typeof aud === 'string' && githubBuildAssignment(endpoint, aud);
    if (assignment && typeof aud === 'string') return { ...assignment, audience: aud };
  } catch {
    return;
  }
}

export function matchesGithubBuildRun(claims: Record<string, unknown>, intent: WorkflowIdentity & { runId: number }) {
  return matchesGithubWorkflow(claims, intent) && claims.run_id === String(intent.runId) && claims.run_attempt === '1';
}
