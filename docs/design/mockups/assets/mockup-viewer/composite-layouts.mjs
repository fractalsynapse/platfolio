const embeddedFeedback = /^embed\/support\/(?:platfolio\/(?:feedback(?:\/pf-1047)?|submit)|starter-web\/submit)\/team-credits-draft\//;
const workspaceAccess = /^dashboard\/teams\/fractalsynapse\/spokes\/studio-sandbox\/access\/(?:blocked|complete|ready)\//;
const workbenchApp = /\/app-user\/(invitation-required|invite-only|projects|public-access)\//;

// Boundaries measured on the reviewed captures. Sign-in forms, standalone widgets
// and motion studies have their own surfaces and do not take these layouts.
export function compositeLayout(path, width, height) {
  if (embeddedFeedback.test(path)) {
    if (width === 360) return {
      header: [[0, 0, 360, 57]],
      page: [[0, 57, 360, 430]],
      dock: [[0, 487, 360, height - 487]],
    };
    if (width === 1440) return {
      header: [[0, 0, 1000, 57]],
      page: [[0, 57, 1000, 368], [0, 425, 1000, height - 425]],
      dock: [[1000, 0, 440, height]],
    };
  }

  if (workspaceAccess.test(path) && width === 1440) return {
    header: [[0, 86, width, 57]],
    sidebar: [[0, 143, 304, height - 143]],
    page: [[0, 0, width, 86], [304, 143, width - 304, height - 143]],
  };

  const workbench = path.match(workbenchApp);
  if (workbench && width === 360 && workbench[1] === "projects") return {
    // The compact original captures a second instance of the app bar near its end.
    header: [[0, 0, width, 60], [0, height - 87, width, 60]],
    page: [[0, 60, width, height - 147], [0, height - 27, width, 27]],
  };
  if (workbench && (width === 360 || width === 1440)) {
    const footerHeight = width === 360 ? 56 : 60;
    return {
      header: [[0, 0, width, 60]],
      page: [[0, 60, width, height - 60 - footerHeight]],
      footer: [[0, height - footerHeight, width, footerHeight]],
    };
  }

  if (path.includes("/export-workbench-staging/registry-handover/") && width === 1487 && height === 1058) return {
    header: [[0, 0, width, 60]],
    scope: [[0, 60, width, 111]],
    sidebar: [[0, 171, 356, 805]],
    page: [[356, 171, width - 356, 805]],
    footer: [[0, 976, width, 82]],
  };
}
