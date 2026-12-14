import type { ProductContract } from '@platfolio/api-contract/product';
import type { JwksIdentityProvider } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { productMcp } from '@platfolio/mcp';
import type { bindConnectionReviews } from './connection-reviews.ts';
import type { bindOperatorReader } from './operator-reader.ts';
import { toolArguments, type bindPublicReader } from './public-operations.ts';
import { describeProblem } from './product-problem.ts';

type ToolHandler = (args: Record<string, unknown>, operatorId?: string) =>
  Promise<{ status: number; body: unknown }>;

type GatewayTools = {
  contract: ProductContract;
  readers: ReadonlyMap<string, ReturnType<typeof bindPublicReader>>;
  operatorReaders: ReadonlyMap<string, ReturnType<typeof bindOperatorReader>>;
  connectionReviews: readonly ReturnType<typeof bindConnectionReviews>[];
  domainPreview: ToolHandler | undefined;
  records: Record<string, ToolHandler | undefined>;
  statusOperation: string;
  admitted: (() => Promise<boolean>) | undefined;
  permits: (scope: string) => boolean;
  apiOrigin: string;
  issuer: string;
  allowedOrigins: readonly string[];
  verifier: JwksIdentityProvider;
  context: KernelContext;
};

export function createProductMcp({ contract, readers, operatorReaders, connectionReviews, domainPreview, records,
  statusOperation, admitted, permits, apiOrigin, issuer, allowedOrigins, verifier, context }: GatewayTools) {
  const publishedTools = Object.entries(contract.tools).flatMap(([name, tool]) => {
    const reader = readers.get(tool.operationId);
    const operatorReader = operatorReaders.get(tool.operationId);
    const previews = connectionReviews.filter(({ operationId }) => operationId === tool.operationId);
    const previewDomain = tool.operationId === 'planSpokeDomain' ? domainPreview : undefined;
    const record = records[tool.operationId];
    if (tool.audience !== 'product' || (!reader && !operatorReader && !previews.length && !previewDomain && !record) ||
      !permits(tool.installation)) return [];
    const operation = contract.operations.get(tool.operationId)!;
    return [{ ...tool, name, capability: operation.policy.capability, requiresOperator: Boolean(operatorReader || previews.length || previewDomain || record),
      invoke: async (args: Record<string, unknown>, operatorId?: string) => {
        const preview = previewDomain ?? previews.find((binding) => binding.matches(args.input))?.tool;
        if ((previews.length || record || operatorReader && operatorReader.name !== statusOperation) && admitted && !await admitted().catch(() => false)) {
          return { result: { ok: false, problem: describeProblem(503, 'The private workspace owner must verify its mail relay first') }, isError: true };
        }
        const input = toolArguments(tool.argumentBindings, args);
        const reply = preview ? await preview(args, operatorId) : record ? await record(args, operatorId) : reader ? await reader.call(input) : operatorId && operatorReader
          ? await operatorReader.call(operatorId, input)
          : { status: 403, body: describeProblem(403) };
        return reply.status >= 200 && reply.status < 300
          ? { result: { ok: true, result: reply.body }, isError: false }
          : { result: { ok: false, problem: reply.body }, isError: true };
      },
    }];
  });
  return productMcp({
    apiOrigin,
    issuer,
    allowedOrigins,
    tools: publishedTools,
    authorize: async (credential) => {
      const result = await verifier.verifyAccessToken(credential);
      if (!result.ok || result.claims.audience.length !== 1) return;
      const { claims } = result;
      const known = claims.scope.includes('platfolio.user')
        ? await context.store.getPersonByIdentity(claims.issuer, claims.subject) : undefined;
      return { clientId: result.claims.clientId, scopes: result.claims.scope,
        ...(known?.ok && known.value.kind === 'human' ? { extra: { operatorId: known.value.id } } : {}),
        expiresAt: Date.parse(result.claims.expiresAt) / 1000 };
    },
  });
}
