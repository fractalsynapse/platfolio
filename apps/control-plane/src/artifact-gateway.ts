import { artifactRegistryListener } from '@platfolio/deployments/artifacts/artifact-gateway';
import { artifactConfigFromEnv } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { runWorker } from '@platfolio/kernel';

runWorker('artifact registry', () => {
  const config = artifactConfigFromEnv(process.env);
  if (!config) throw new Error('The artifact gateway needs artifact registry configuration');
  return {
    server: { host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 8080),
      requestTimeoutMs: 0, socketTimeoutMs: 0 },
    requiredServices: ['server', 'extensions'],
    extensions: [{
      id: 'marketplace-oci-registry',
      onBoot({ server }) {
        const listener = artifactRegistryListener(config);
        const unmount = ['/v2', '/status'].map((path) => server.mountGateway(path, listener));
        return () => unmount.forEach((remove) => remove());
      },
    }],
  };
});
