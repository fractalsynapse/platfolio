import { readFileSync } from 'node:fs';
import { readProductContract } from '../packages/api-contract/src/product.ts';

function read(name: string): string {
  return readFileSync(new URL(`../design/${name}.yaml`, import.meta.url), 'utf8');
}

const result = readProductContract({ openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') });
console.log(`Product contracts agree on ${String(Object.keys(result.routes).length)} routes, ${String(result.operations.size)} HTTP operations, and ${String(Object.keys(result.tools).length)} MCP tools.`);
