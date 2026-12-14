import type { Store } from './persistence.ts';
import { SpokePackageAdmission, spokePackageAudit, type SpokePackageCatalog } from './spoke-package-catalog.ts';

export function memorySpokePackages(audit: Store['appendAudit']): SpokePackageCatalog {
  type Grant = { admission: SpokePackageAdmission; admittedBy: string; withdrawnBy?: string };
  const teams = new Map<string, Map<string, Grant>>();
  return {
    async list(team) {
      return [...(teams.get(team)?.values() ?? [])].flatMap((grant) => grant.withdrawnBy ? [] : [structuredClone(grant.admission)]);
    },
    async read(team, id, includeWithdrawn) {
      const grant = teams.get(team)?.get(id);
      if (grant && (!grant.withdrawnBy || includeWithdrawn)) return structuredClone(grant.admission);
    },
    async admit(team, id, actor, value) {
      const grants = teams.get(team) ?? new Map<string, Grant>();
      if (grants.has(id)) return false;
      grants.set(id, { admission: SpokePackageAdmission.parse(value), admittedBy: actor });
      teams.set(team, grants);
      await audit(spokePackageAudit('admitted', team, id, actor));
      return true;
    },
    async withdraw(team, id, actor) {
      const grant = teams.get(team)?.get(id);
      if (!grant || grant.withdrawnBy) return false;
      grant.withdrawnBy = actor;
      await audit(spokePackageAudit('withdrawn', team, id, actor));
      return true;
    },
  };
}
