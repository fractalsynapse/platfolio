export function installationRole(): 'hub' | 'spoke' {
  const role = process.env.PLATFOLIO_INSTALLATION_ROLE;
  if (role === 'hub') return role;
  if (role === 'private') return 'spoke';
  throw new Error('Configure the Platfolio web installation role');
}
