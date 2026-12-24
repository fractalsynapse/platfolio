/** The host routes only an installed catalog's own namespace to this binding. */
export interface MarketplaceCatalogProvider {
  handle(input: {
    request: Request;
    path: string;
    authorizeTeamOwner(teamId: string): Promise<200 | 401 | 403 | 404>;
  }): Promise<Response>;
  /** Called only for a currently enabled installation revision. */
  reconcile?(): Promise<void>;
}

export interface MarketplaceCatalogContext {
  installationId: string;
  settings: Readonly<Record<string, string>>;
}
