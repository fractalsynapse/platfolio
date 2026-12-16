# @platfolio/cloudflare

Cloudflare DNS and R2 bucket binding adapters.

The release build bundles this workspace and sets its npm version from the stable Platfolio repository tag.

## Attach a bucket to an app

Enable a reviewed Cloudflare release with object storage for the app or its
workspace. The spoke operator grants one existing bucket to one app,
environment, and container in OpenBao KV v2 at
`customer-launch/integrations/r2/<app-id>/<environment>`. The entry takes
`teamId`, `appId`, `environment`, `service`, `accountId`, `bucket`,
`credentialRef`, `accessKeyId`, and `secretAccessKey`. Use R2 S3 credentials
restricted to that bucket and to the access the container needs.

In the app's environment Configuration, use **Map R2 bucket inputs** for the
authorized container. The five bindings are `R2_ENDPOINT`, `R2_BUCKET`,
`R2_REGION`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`. Save the mappings
and review the deployment or the cold redeploy of an existing Railway app. The
spoke verifies the exact bucket with S3 HeadBucket before approval and
revalidates the grant and adapter before placing values. A successful check
confirms bucket access. The application needs to verify its own object reads
or writes. Disabling Cloudflare stops new placements. Existing containers
retain values already delivered to them.
