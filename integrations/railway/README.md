# @platfolio/railway

Railway hosting, private workspace installation and volume backup adapters.

The release build bundles this workspace and sets its npm version from the stable Platfolio repository tag.

For a staging-only Starter Web spoke connection, set the installation worker’s
`PLATFOLIO_LAUNCH_APP_PROJECT` to the pre-provisioned Railway project ID. The project
must belong to the configured Railway workspace, be named `starter-web`, contain
only the `staging` environment, and carry the hosting ownership marker for the
Starter Web app. In Railway consent, select only that project. The grant can
deploy into its existing staging environment, including reviewed R2 inputs.
