export function reviewedPairingSettings(variables: Record<string, unknown> | undefined) {
  const keys = ['PLATFOLIO_REGISTRY_ORIGIN', 'PLATFOLIO_MARKETPLACE_PAIRING_SITE', 'PLATFOLIO_MARKETPLACE_PAIRING_NAME'];
  const values = keys.map((key) => (variables?.[key] as { defaultValue?: string } | undefined)?.defaultValue);
  if (!values[1]) return {};
  return Object.fromEntries(keys.map((key, index) => {
    const value = values[index];
    if (!value || (index < 2 && (new URL(value).origin !== value || !value.startsWith('https://')))) {
      throw new Error('The reviewed marketplace pairing settings are incomplete');
    }
    return [key, value];
  }));
}
