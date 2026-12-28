// This image is the PostgreSQL 17 pin used by the Server spoke rehearsal.
export const fleetPostgresImage = 'docker.io/library/postgres:17@sha256:2c8b5bd9fc09bfde001dd6a6f7cd19294a20be098d555b64c945a1de8a233a49';
export const fleetPostgresVolume = { name: 'managed-postgres-data', target: '/var/lib/postgresql/data' } as const;
