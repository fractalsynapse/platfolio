import { platformDeploymentDependencies } from '@platfolio/deployments/hosting/platform-dependencies';
import { boot, configFromEnv, runControlPlane } from '@platfolio/control-plane';
import { gatewayRole } from '../../../packages/kernel/src/gateway-profile.ts';
import { loadPlugins } from '../../../packages/kernel/src/plugin-loader.ts';
import { productGateway } from './product.ts';

runControlPlane(async () => {
  const config = configFromEnv(process.env);
  const gateway = productGateway(config, process.env);
  const role = gatewayRole(config.role);
  const loaded = await loadPlugins(role, 'api');
  const plugins = role === 'spoke'
    ? { ...loaded, deploymentDependencies: [...platformDeploymentDependencies, ...loaded.deploymentDependencies] }
    : loaded;
  return boot({ ...config, plugins }, fetch, [gateway, ...plugins.extensions]);
});
