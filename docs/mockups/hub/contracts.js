// Review-only projection from docs/sitemap.yaml, docs/openapi.yaml, and docs/mcp.yaml.
const reviewContracts = {
  "home": {
    "path": "/",
    "access": "public",
    "operations": {
      "getInstallation": {
        "method": "GET",
        "path": "/api/v2/system",
        "actor": "public"
      },
      "createContinuation": {
        "method": "POST",
        "path": "/api/v2/account/continuations",
        "actor": "session"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_installation",
        "operation": "getInstallation"
      }
    ]
  },
  "marketplace": {
    "path": "/marketplace",
    "access": "public",
    "operations": {
      "listPlatforms": {
        "method": "GET",
        "path": "/api/v2/platforms",
        "actor": "public"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_platforms",
        "operation": "listPlatforms"
      }
    ]
  },
  "marketplace-listing": {
    "path": "/marketplace/{listingId}",
    "access": "public",
    "operations": {
      "getPlatform": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}",
        "actor": "public"
      },
      "listPlatformReleases": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}/releases",
        "actor": "public"
      },
      "listOffers": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}/offers",
        "actor": "public"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_platform",
        "operation": "getPlatform"
      },
      {
        "name": "platfolio_list_platform_releases",
        "operation": "listPlatformReleases"
      },
      {
        "name": "platfolio_list_public_offers",
        "operation": "listOffers"
      }
    ]
  },
  "marketplace-release": {
    "path": "/marketplace/{listingId}/releases/{releaseId}",
    "access": "public",
    "operations": {
      "getPlatformRelease": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}/releases/{releaseId}",
        "actor": "public"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_platform_release",
        "operation": "getPlatformRelease"
      }
    ]
  },
  "run-spoke": {
    "path": "/run-private",
    "access": "public",
    "operations": {
      "createContinuation": {
        "method": "POST",
        "path": "/api/v2/account/continuations",
        "actor": "session"
      }
    },
    "tools": []
  },
  "sign-in": {
    "path": "/sign-in",
    "access": "authentication_entry",
    "operations": {
      "getSession": {
        "method": "GET",
        "path": "/api/v2/account/session",
        "actor": "session"
      },
      "listTeams": {
        "method": "GET",
        "path": "/api/v2/teams",
        "actor": "session"
      },
      "createContinuation": {
        "method": "POST",
        "path": "/api/v2/account/continuations",
        "actor": "session"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_teams",
        "operation": "listTeams"
      }
    ]
  },
  "workspace": {
    "path": "/dashboard",
    "access": "signed_in",
    "operations": {
      "getSession": {
        "method": "GET",
        "path": "/api/v2/account/session",
        "actor": "session"
      },
      "listTeams": {
        "method": "GET",
        "path": "/api/v2/teams",
        "actor": "session"
      },
      "listInvitations": {
        "method": "GET",
        "path": "/api/v2/account/invitations",
        "actor": "session"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_teams",
        "operation": "listTeams"
      }
    ]
  },
  "new-spoke": {
    "path": "/dashboard/teams/{teamSlug}/spokes/new",
    "access": "team_owner",
    "operations": {
      "listSpokePackages": {
        "method": "GET",
        "path": "/api/v2/spoke-packages",
        "actor": "session"
      },
      "getSpokePackage": {
        "method": "GET",
        "path": "/api/v2/spoke-packages/{releaseId}",
        "actor": "session"
      },
      "listConnections": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/connections",
        "actor": "member"
      },
      "beginConnection": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/connections",
        "actor": "interactive_team_owner"
      },
      "planSpokeChange": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spoke-plans",
        "actor": "owner"
      },
      "completeIntegration": {
        "method": "GET",
        "path": "/api/v2/callbacks/integrations/{integrationId}",
        "actor": "provider_callback"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_connections",
        "operation": "listConnections"
      },
      {
        "name": "platfolio_list_spoke_packages",
        "operation": "listSpokePackages"
      },
      {
        "name": "platfolio_get_spoke_package",
        "operation": "getSpokePackage"
      },
      {
        "name": "platfolio_plan_spoke_change",
        "operation": "planSpokeChange"
      }
    ]
  },
  "review-plan": {
    "path": "/dashboard/changes/{planId}",
    "access": "record_policy",
    "operations": {
      "getPlan": {
        "method": "GET",
        "path": "/api/v2/plans/{planId}",
        "actor": "session"
      },
      "approvePlan": {
        "method": "POST",
        "path": "/api/v2/plans/{planId}/approvals",
        "actor": "interactive_operator"
      },
      "applyPlan": {
        "method": "POST",
        "path": "/api/v2/plans/{planId}/applications",
        "actor": "session"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_plan",
        "operation": "getPlan"
      },
      {
        "name": "platfolio_apply_approved_change",
        "operation": "applyPlan"
      }
    ]
  },
  "operation": {
    "path": "/dashboard/operations/{operationId}",
    "access": "record_policy",
    "operations": {
      "getOperation": {
        "method": "GET",
        "path": "/api/v2/operations/{operationId}",
        "actor": "session"
      },
      "retryOperation": {
        "method": "POST",
        "path": "/api/v2/operations/{operationId}/retries",
        "actor": "session"
      },
      "cancelOperation": {
        "method": "POST",
        "path": "/api/v2/operations/{operationId}/cancellation",
        "actor": "session"
      },
      "getSpoke": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}",
        "actor": "member"
      },
      "revealSpokeBootstrap": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}/first-sign-in",
        "actor": "interactive_team_owner"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_spoke",
        "operation": "getSpoke"
      },
      {
        "name": "platfolio_get_operation",
        "operation": "getOperation"
      },
      {
        "name": "platfolio_retry_operation",
        "operation": "retryOperation"
      },
      {
        "name": "platfolio_cancel_operation",
        "operation": "cancelOperation"
      }
    ]
  },
  "spokes": {
    "path": "/dashboard/teams/{teamSlug}/spokes",
    "access": "team_member",
    "operations": {
      "listSpokes": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/spokes",
        "actor": "member"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_spokes",
        "operation": "listSpokes"
      }
    ]
  },
  "spoke": {
    "path": "/dashboard/teams/{teamSlug}/spokes/{spokeId}",
    "access": "team_member",
    "operations": {
      "getSpoke": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}",
        "actor": "member"
      },
      "getSpokePackage": {
        "method": "GET",
        "path": "/api/v2/spoke-packages/{releaseId}",
        "actor": "session"
      },
      "revealSpokeBootstrap": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}/first-sign-in",
        "actor": "interactive_team_owner"
      },
      "planSpokeChange": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spoke-plans",
        "actor": "owner"
      }
    },
    "tools": [
      {
        "name": "platfolio_get_spoke_package",
        "operation": "getSpokePackage"
      },
      {
        "name": "platfolio_get_spoke",
        "operation": "getSpoke"
      },
      {
        "name": "platfolio_plan_spoke_change",
        "operation": "planSpokeChange"
      }
    ]
  },
  "spoke-domains": {
    "path": "/dashboard/teams/{teamSlug}/spokes/{spokeId}/environments/{environment}/domains",
    "access": "team_owner",
    "operations": {
      "listSpokeDomains": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}/environments/{environment}/domains",
        "actor": "member"
      },
      "planSpokeDomain": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}/environments/{environment}/domain-plans",
        "actor": "owner"
      },
      "probeSpokeDomain": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/spokes/{spokeId}/environments/{environment}/domain-probes",
        "actor": "owner"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_spoke_domains",
        "operation": "listSpokeDomains"
      },
      {
        "name": "platfolio_plan_spoke_domain",
        "operation": "planSpokeDomain"
      }
    ]
  },
  "owner-setup": {
    "path": "/dashboard/setup",
    "access": "local_owner",
    "operations": {
      "getSetup": {
        "method": "GET",
        "path": "/api/v2/setup",
        "actor": "session"
      },
      "setSetupChoice": {
        "method": "PUT",
        "path": "/api/v2/setup",
        "actor": "local_owner"
      },
      "verifyMail": {
        "method": "PUT",
        "path": "/api/v2/setup/mail",
        "actor": "installation_admin"
      },
      "getMail": {
        "method": "GET",
        "path": "/api/v2/setup/mail",
        "actor": "installation_admin"
      },
      "getVault": {
        "method": "GET",
        "path": "/api/v2/setup/vault",
        "actor": "session"
      },
      "runVaultRecovery": {
        "method": "POST",
        "path": "/api/v2/setup/vault/recovery",
        "actor": "local_owner"
      },
      "enrollMarketplace": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/marketplace-connection",
        "actor": "interactive_team_owner"
      },
      "provisionIncludedRegistry": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/registry/included",
        "actor": "owner"
      },
      "attachExistingRegistry": {
        "method": "POST",
        "path": "/api/v2/teams/{teamId}/registry/existing",
        "actor": "interactive_team_owner"
      }
    },
    "tools": []
  },
  "team-marketplace": {
    "path": "/dashboard/teams/{teamSlug}/marketplace",
    "access": "team_member",
    "operations": {
      "listPlatforms": {
        "method": "GET",
        "path": "/api/v2/platforms",
        "actor": "public"
      },
      "getPlatform": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}",
        "actor": "public"
      },
      "listPlatformReleases": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}/releases",
        "actor": "public"
      },
      "getPlatformRelease": {
        "method": "GET",
        "path": "/api/v2/platforms/{listingId}/releases/{releaseId}",
        "actor": "public"
      },
      "getMarketplaceConnection": {
        "method": "GET",
        "path": "/api/v2/teams/{teamId}/marketplace-connection",
        "actor": "member"
      }
    },
    "tools": [
      {
        "name": "platfolio_list_platforms",
        "operation": "listPlatforms"
      },
      {
        "name": "platfolio_get_platform",
        "operation": "getPlatform"
      },
      {
        "name": "platfolio_list_platform_releases",
        "operation": "listPlatformReleases"
      },
      {
        "name": "platfolio_get_platform_release",
        "operation": "getPlatformRelease"
      },
      {
        "name": "platfolio_get_marketplace_connection",
        "operation": "getMarketplaceConnection"
      }
    ]
  }
};
