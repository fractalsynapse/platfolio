import { boot, configFromEnv, runControlPlane } from '@platfolio/control-plane';
import { productGateway } from './product.ts';

runControlPlane(() => {
  const config = configFromEnv(process.env);
  return boot(config, fetch, [productGateway(config, process.env)]);
});
