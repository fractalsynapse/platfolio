import { boot, configFromEnv, runControlPlane } from '@platfolio/control-plane';
import { gatewayRole } from '../../../packages/kernel/src/gateway-profile.ts';
import { loadPlugins } from '../../../packages/kernel/src/plugin-loader.ts';
import { productGateway } from './product.ts';

runControlPlane(async () => {
  const config = configFromEnv(process.env);
  const gateway = productGateway(config, process.env);
  const plugins = await loadPlugins(gatewayRole(config.role), 'api');
  return boot({ ...config, plugins }, fetch, [gateway, ...plugins.extensions]);
});
