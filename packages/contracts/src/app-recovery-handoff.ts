export function appRecoveryPurpose(input: {
  teamId: string; appId: string; environment: string; deploymentId: string; requestKey: string;
}) {
  return 'platfolio-app-recovery:v1:' + JSON.stringify([input.teamId, input.appId, input.environment, input.deploymentId, input.requestKey]);
}
