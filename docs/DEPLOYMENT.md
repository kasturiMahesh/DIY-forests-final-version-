# Deploying DIY Forests to AWS: ECS Express Mode (alternative)

> **The main way to deploy is now Amazon Lightsail: [DEPLOYMENT-LIGHTSAIL.md](DEPLOYMENT-LIGHTSAIL.md).** This guide
> (ECS Express Mode, RDS) is kept as an alternative for when the site outgrows one server. The app and its image are
> the same; only the hosting differs (here: task role instead of an IAM user's key, Parameter Store instead of
> `app.env`, the AWS load balancer instead of Caddy).

One Docker container on **ECS Express Mode** (Fargate, 0.5 vCPU, 1 GB, port 3000, 1 to 3 tasks) behind the HTTPS
load balancer Express Mode creates, with **RDS PostgreSQL 16** for data and **SES** for email, all in **Mumbai
(`ap-south-1`)**. Secrets reach the container as environment variables from **SSM Parameter Store**.

Placeholders: `<ACCOUNT_ID>` is your 12-digit AWS account id, `<DOMAIN>` is the site's domain (for example
`diyforests.in`).

Contents:

1. [What happens when a container starts](#what-happens-when-a-container-starts)
2. [Environment variables](#environment-variables)
3. [One-time AWS setup](#one-time-aws-setup)
4. [Build and push the image to ECR](#build-and-push-the-image-to-ecr)
5. [Create or update the ECS Express service](#create-or-update-the-ecs-express-service)
6. [IAM](#iam)
7. [Deploying from GitHub Actions](#deploying-from-github-actions)
8. [Creating the first admin](#creating-the-first-admin)
9. [Listing and removing admins](#listing-and-removing-admins)
10. [Admin two-step sign-in](#admin-two-step-sign-in)
11. [Rollback](#rollback)
12. [Running the production image locally](#running-the-production-image-locally)

## What happens when a container starts

`node scripts/docker-entrypoint.mjs` (the image's default command, run under `tini`):

1. **Checks the configuration.** Any problem (a missing secret, a test/live Razorpay mismatch, `EMAIL_TRANSPORT` not
   `ses`, and so on) is printed as one line per problem and the container exits with code 1. The deployment then
   fails instead of serving errors. Secret values are never printed.
2. **Runs `prisma migrate deploy`** under a PostgreSQL advisory lock, so when several tasks start together only one
   migrates and the others wait (up to `MIGRATE_LOCK_TIMEOUT_MS`), then find nothing to do.
3. **Starts the Next.js server** on port 3000. At startup it logs the payment mode (`[startup] payments: razorpay
live (REAL MONEY)` for example; never a key), connects to the database, and runs the stuck-refund check, which then
   repeats every 10 minutes.

There are two health checks. Neither needs a login, both are never cached, and neither says anything about an error:

- `GET /api/health` is the **liveness** check, for the ECS / load balancer health check. It answers `200 {"ok":true}`
  whenever the server is up and never calls the database, so a database outage does not make ECS replace every
  container (new ones could not reach the database either, and all traffic would drop).
- `GET /api/health/deep` is the **database** check, for alarms (see [Alarms](#alarms)). It answers `200 {"ok":true}`
  when the database replies to `SELECT 1` within 2 seconds, otherwise `503 {"ok":false}`.

Keep a health check grace period of about 60 seconds, so the migrations step (above) has time to finish.

## Environment variables

"Secret" means: store it in Parameter Store as a `SecureString` and pass it to the container as a secret, never as
plain text in the task definition. Everything else can be a plain environment variable.

| Name                                          | Example                                                                                           | Required in production | Secret        | Notes                                                                                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                | `postgresql://diyforests:<password>@<rds-endpoint>:5432/diyforests?schema=public&sslmode=require` | yes                    | yes           | RDS for PostgreSQL 16 requires TLS by default, so keep `sslmode=require`.                                                                                                                                        |
| `NEXTAUTH_SECRET`                             | output of `openssl rand -base64 32`                                                               | yes                    | yes           | At least 32 characters. Changing it signs everyone out and invalidates password-reset links.                                                                                                                     |
| `NEXTAUTH_URL`                                | `https://<DOMAIN>`                                                                                | yes                    | no            | Must be `https://`. The public address of the site; used in emails and sign-in.                                                                                                                                  |
| `AUTH_TRUST_HOST`                             | `true`                                                                                            | yes                    | no            | Must be `true`: the app sits behind the load balancer.                                                                                                                                                           |
| `TRUSTED_PROXY_HOPS`                          | `1`                                                                                               | no (default `1`)       | no            | How many proxies append to `X-Forwarded-For`. `1` = the AWS load balancer. Set `2` only if you add CloudFront in front. `0` ignores the header.                                                                  |
| `PAYMENT_GATEWAY_MODE`                        | `razorpay`                                                                                        | yes                    | no            | Must be `razorpay` in production.                                                                                                                                                                                |
| `RAZORPAY_KEY_ID`                             | `rzp_test_AbCdEf123456` or `rzp_live_AbCdEf123456`                                                | yes                    | no            | Public: the browser receives it to open Checkout.                                                                                                                                                                |
| `RAZORPAY_KEY_SECRET`                         | from the Razorpay dashboard                                                                       | yes                    | yes           |                                                                                                                                                                                                                  |
| `RAZORPAY_WEBHOOK_SECRET`                     | a long random string                                                                              | yes                    | yes           | The secret you type when adding the webhook in Razorpay (see below).                                                                                                                                             |
| `RAZORPAY_ALLOW_LIVE`                         | `false`                                                                                           | no (default `false`)   | no            | `true` is the only way to accept a `rzp_live_` key, and then the key must be live. Any mismatch stops the container.                                                                                             |
| `EMAIL_TRANSPORT`                             | `ses`                                                                                             | yes                    | no            | Must be `ses` in production.                                                                                                                                                                                     |
| `EMAIL_FROM`                                  | `DIY Forests <bookings@<DOMAIN>>`                                                                 | yes                    | no            | The address must belong to a verified SES identity.                                                                                                                                                              |
| `AWS_REGION`                                  | `ap-south-1`                                                                                      | no (default)           | no            | SES region. ECS sets it for you.                                                                                                                                                                                 |
| `SUPPORT_INBOX_EMAIL`                         | `clients@afforestt.com`                                                                           | no                     | no            | Where contact-form messages go. Default `clients@afforestt.com`.                                                                                                                                                 |
| `GEOIP_DB_PATH`                               | `data/GeoLite2-City.mmdb`                                                                         | no                     | no            | Visitor location for video leads. The image includes the file only if it was present at build time; without it, locations are left blank.                                                                        |
| `MIGRATE_LOCK_TIMEOUT_MS`                     | `600000`                                                                                          | no (default 10 min)    | no            | How long a starting container waits for another one's migrations.                                                                                                                                                |
| `SKIP_MIGRATIONS`                             | `true`                                                                                            | no                     | no            | Emergency use only: start without running migrations.                                                                                                                                                            |
| `ADMIN_TOTP_KEY`                              | output of `openssl rand -hex 32`                                                                  | yes                    | yes           | Needed only when `ADMIN_TWO_STEP=on`. Encrypts admins' two-step sign-in secrets ([Admin two-step sign-in](#admin-two-step-sign-in)). 32 bytes as 64 hex characters. Changing it means every admin sets up again. |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | see [Creating the first admin](#creating-the-first-admin)                                         | no                     | password: yes | Only for the one-off `npm run admin:*` tasks. Never put them on the service.                                                                                                                                     |
| `LOCAL_PRODUCTION_CHECK`                      | `true`                                                                                            | **never on AWS**       | no            | Only for running the production image on your own machine (see the last section). Refused unless `NEXTAUTH_URL` is a localhost address.                                                                          |

Set by the image, do not change: `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`. Used only in development and
tests: `EMAIL_OUTBOX_DIR`, `RAZORPAY_API_BASE` (ignored in production), `TEST_DATABASE_URL`.

## One-time AWS setup

All in region `ap-south-1`.

**RDS.** Create an RDS for PostgreSQL 16 instance (for example `db.t4g.micro`, 20 GB gp3, automated backups on, 7+ days,
deletion protection on) in private subnets of the VPC the service will use. Create the database `diyforests`. Its
security group should allow port 5432 only from the ECS service's security group.

**SES.**

1. Verify the domain `<DOMAIN>` as an SES identity in `ap-south-1` (add the DKIM CNAME records it gives you). Add an
   SPF record and a DMARC record (`_dmarc.<DOMAIN>  TXT  "v=DMARC1; p=none; rua=mailto:<you>"`) so mail is not marked
   as spam.
2. **Request production access** (SES console, Account dashboard). Until then SES only sends to verified addresses,
   so customers would get nothing. A failed email never breaks a booking; it is listed under Admin, Emails not sent.

**Parameter Store.** One `SecureString` per secret (the AWS-managed key `aws/ssm` is fine):

```sh
aws ssm put-parameter --region ap-south-1 --type SecureString --name /diyforests/prod/DATABASE_URL --value '<url>'
aws ssm put-parameter --region ap-south-1 --type SecureString --name /diyforests/prod/NEXTAUTH_SECRET --value "$(openssl rand -base64 32)"
aws ssm put-parameter --region ap-south-1 --type SecureString --name /diyforests/prod/RAZORPAY_KEY_SECRET --value '<secret>'
aws ssm put-parameter --region ap-south-1 --type SecureString --name /diyforests/prod/RAZORPAY_WEBHOOK_SECRET --value '<secret>'
aws ssm put-parameter --region ap-south-1 --type SecureString --name /diyforests/prod/ADMIN_TOTP_KEY --value "$(openssl rand -hex 32)"
```

To avoid secrets in your shell history, type a space before each command (bash with `HISTCONTROL=ignorespace`) or
use the Parameter Store console.

**ECR.** One repository for the image:

```sh
aws ecr create-repository --region ap-south-1 --repository-name diy-forests \
  --image-tag-mutability IMMUTABLE --image-scanning-configuration scanOnPush=true
```

Tags are immutable, so a tag (the git commit) always means the same image, which is what makes rollback safe.

**Razorpay webhook.** In the Razorpay dashboard (Settings, Webhooks), add `https://<DOMAIN>/api/webhooks/razorpay`
with the secret you stored as `RAZORPAY_WEBHOOK_SECRET`, and the events `payment.captured`, `payment.failed`,
`refund.created`, `refund.processed` and `refund.failed`. Do this separately for Test and Live mode. Bookings do not
depend on the webhook alone: the app also asks Razorpay directly after Checkout, while the customer's checkout polls,
and every 5 minutes for unpaid bookings from the last 24 hours (see the README). Keep the webhook anyway: it is the
only source for refund outcomes and failed payments.

## Build and push the image to ECR

From the project folder, on any machine with Docker (on Apple silicon the `--platform` flag matters):

```sh
ACCOUNT_ID=<ACCOUNT_ID>
REGISTRY=$ACCOUNT_ID.dkr.ecr.ap-south-1.amazonaws.com
TAG=$(git rev-parse --short=12 HEAD)

aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin $REGISTRY
docker build --platform linux/amd64 -t $REGISTRY/diy-forests:$TAG .
docker push $REGISTRY/diy-forests:$TAG
```

To include visitor locations, put `GeoLite2-City.mmdb` in `data/` before building (see `data/README.md`). It is a
licensed file and is never committed.

## Create or update the ECS Express service

Create it once, in the console (ECS, Express Mode) or with `aws ecs create-express-gateway-service`:

- Image: `<ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com/diy-forests:<TAG>`, container port `3000`.
- CPU 0.5 vCPU, memory 1 GB; scaling minimum 1, maximum 3 tasks.
- Health check path: `/api/health` (liveness only; never `/api/health/deep`).
- Environment variables: the non-secret rows of the table above.
- Secrets: each secret row, with the value set to the parameter's ARN
  (`arn:aws:ssm:ap-south-1:<ACCOUNT_ID>:parameter/diyforests/prod/DATABASE_URL`, ...).
- Task role: `diyforests-task` (see [IAM](#iam)). Execution role and infrastructure role: the ones Express Mode offers
  to create, with the Parameter Store read permission below added to the execution role.
- Networking: the VPC and subnets that can reach RDS, and a security group that RDS accepts.

Then point `<DOMAIN>` at the service's URL (Express Mode gives each service an HTTPS address; add your own domain and
certificate in its settings) and set `NEXTAUTH_URL` to match.

To deploy a new image by hand, change only the image and keep everything else exactly as it is:

```sh
SERVICE_ARN=<the service ARN>
aws ecs describe-express-gateway-service --region ap-south-1 --service-arn $SERVICE_ARN \
  --query 'service.activeConfigurations[0].primaryContainer' --output json > container.json
jq --arg image "$REGISTRY/diy-forests:$TAG" '.image = $image' container.json > container-new.json
aws ecs update-express-gateway-service --region ap-south-1 --service-arn $SERVICE_ARN \
  --primary-container file://container-new.json
```

ECS starts the new tasks, waits for `/api/health`, then stops the old ones. If the new container fails its startup
check (a configuration error) the old tasks keep serving.

## Alarms

Watch `/api/health/deep` from outside, so an alarm fires when the site is up but cannot reach the database. A Route 53
health check is the simplest way. Its metrics are always in us-east-1, so the alarm and its SNS topic go there too:

```sh
aws route53 create-health-check --caller-reference diyforests-deep-$(date +%s) \
  --health-check-config Type=HTTPS,FullyQualifiedDomainName=<DOMAIN>,Port=443,ResourcePath=/api/health/deep,RequestInterval=30,FailureThreshold=3
# note the HealthCheck.Id it prints, then:
aws sns create-topic --region us-east-1 --name diyforests-alarms
aws sns subscribe --region us-east-1 --topic-arn arn:aws:sns:us-east-1:<ACCOUNT_ID>:diyforests-alarms \
  --protocol email --notification-endpoint <YOUR_EMAIL>      # confirm the email it sends
aws cloudwatch put-metric-alarm --region us-east-1 --alarm-name diyforests-database-health \
  --namespace AWS/Route53 --metric-name HealthCheckStatus --dimensions Name=HealthCheckId,Value=<HEALTH_CHECK_ID> \
  --statistic Minimum --period 60 --evaluation-periods 2 --threshold 1 --comparison-operator LessThanThreshold \
  --treat-missing-data breaching --alarm-actions arn:aws:sns:us-east-1:<ACCOUNT_ID>:diyforests-alarms
```

A CloudWatch Synthetics canary or any uptime service pointed at `https://<DOMAIN>/api/health/deep` works just as well.
Do not use `/api/health/deep` as the ECS health check.

## IAM

**Task role `diyforests-task`** (what the app itself may do). It needs only to send email from the verified identity:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "ses:SendEmail",
      "Resource": "arn:aws:ses:ap-south-1:<ACCOUNT_ID>:identity/<DOMAIN>"
    }
  ]
}
```

Trust policy: `ecs-tasks.amazonaws.com`. The app uses no AWS keys: the SDK takes the task role's temporary
credentials. If you later add an SES configuration set, add its ARN
(`arn:aws:ses:ap-south-1:<ACCOUNT_ID>:configuration-set/<NAME>`) to `Resource`.

**Execution role** (what ECS needs to start the container). The managed policy
`AmazonECSTaskExecutionRolePolicy` plus reading the parameters:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "ssm:GetParameters",
      "Resource": "arn:aws:ssm:ap-south-1:<ACCOUNT_ID>:parameter/diyforests/prod/*"
    }
  ]
}
```

With a customer-managed KMS key instead of `aws/ssm`, also allow `kms:Decrypt` on that key.

**GitHub deploy role**: see the next section.

## Deploying from GitHub Actions

`.github/workflows/deploy.yml` runs only when started by hand (Actions, Deploy to AWS, Run workflow). It:

1. checks types, lint and formatting, and runs the tests against a throwaway PostgreSQL 16;
2. builds the image for `linux/amd64`, tagged with the commit, and pushes it to ECR;
3. changes the service's image (nothing else) and waits until the new tasks are running.

It signs in to AWS with **GitHub OIDC**, so no AWS keys are stored in GitHub.

**Repository settings** (Settings, Secrets and variables, Actions, Variables):

| Variable              | Example                                                             |
| --------------------- | ------------------------------------------------------------------- |
| `AWS_DEPLOY_ROLE_ARN` | `arn:aws:iam::<ACCOUNT_ID>:role/diyforests-github-deploy`           |
| `ECR_REPOSITORY`      | `diy-forests`                                                       |
| `ECS_SERVICE_ARN`     | the Express service's ARN                                           |
| `ECS_CLUSTER`         | the cluster the service runs in (Express Mode's default: `default`) |

Optional secrets `MAXMIND_ACCOUNT_ID` and `MAXMIND_LICENSE_KEY` make the build download GeoLite2-City so visitor
locations work; without them the image has none.

Create a GitHub environment called `production` (Settings, Environments). Add required reviewers there if a deploy
should need a second person's approval.

**One-time: GitHub as an identity provider in AWS:**

```sh
aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com
```

**The role `diyforests-github-deploy`.** Trust policy (only this repository's `production` environment can assume it):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:kasturiMahesh/DIY-forests-final-version-:environment:production"
        }
      }
    }
  ]
}
```

Permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*" },
    {
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:BatchGetImage",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage"
      ],
      "Resource": "arn:aws:ecr:ap-south-1:<ACCOUNT_ID>:repository/diy-forests"
    },
    {
      "Effect": "Allow",
      "Action": [
        "ecs:DescribeExpressGatewayService",
        "ecs:UpdateExpressGatewayService",
        "ecs:DescribeServices"
      ],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": [
        "arn:aws:iam::<ACCOUNT_ID>:role/diyforests-task",
        "arn:aws:iam::<ACCOUNT_ID>:role/<EXECUTION_ROLE_NAME>",
        "arn:aws:iam::<ACCOUNT_ID>:role/<INFRASTRUCTURE_ROLE_NAME>"
      ]
    }
  ]
}
```

The ECS actions use `"Resource": "*"` because the resource-level permissions of the new Express Mode actions are not
listed consistently yet; narrow them to the service ARN once your first deploy works. `iam:PassRole` is there because
an update hands the service's existing roles back to ECS; if your first deploy works without it, remove it.

## Creating the first admin

Admins can only be created with `npm run admin:create`. There is no web page or API for it. In the
container, the script reads its input from environment variables, so it needs no terminal:

| Variable         | Required | Notes                                                               |
| ---------------- | -------- | ------------------------------------------------------------------- |
| `ADMIN_EMAIL`    | yes      | Lower-cased before saving. If it already has an account, see below. |
| `ADMIN_PASSWORD` | yes      | At least 12 characters (the same rule as sign-up). Never printed.   |
| `ADMIN_NAME`     | no       | Display name.                                                       |

Run it as a one-off ECS task from the service's own task definition. The task definition already gets
`DATABASE_URL` from Parameter Store. The database must already be migrated, which happens when the service
starts, so deploy the service first.

1. Look up the values the command needs (region `ap-south-1`; `<SERVICE>` and `<CLUSTER>` are the names
   ECS Express Mode gave your service and cluster):

   ```sh
   aws ecs describe-services --region ap-south-1 --cluster <CLUSTER> --services <SERVICE> \
     --query 'services[0].{taskDefinition: taskDefinition, network: networkConfiguration.awsvpcConfiguration}'

   aws ecs describe-task-definition --region ap-south-1 --task-definition <TASK_DEFINITION_ARN> \
     --query 'taskDefinition.containerDefinitions[0].name'
   ```

2. Put the overrides in a file, so the password does not end up in your shell history. Save it as
   `admin-overrides.json`:

   ```json
   {
     "containerOverrides": [
       {
         "name": "<CONTAINER_NAME>",
         "command": ["npm", "run", "admin:create"],
         "environment": [
           { "name": "ADMIN_EMAIL", "value": "owner@example.com" },
           { "name": "ADMIN_NAME", "value": "Site owner" },
           { "name": "ADMIN_PASSWORD", "value": "<A ONE-TIME PASSWORD, 12+ CHARACTERS>" }
         ]
       }
     ]
   }
   ```

3. Run the task, wait for it to stop, then read its exit code:

   ```sh
   TASK_ARN=$(aws ecs run-task --region ap-south-1 \
     --cluster <CLUSTER> \
     --launch-type FARGATE \
     --task-definition <TASK_DEFINITION_ARN> \
     --network-configuration 'awsvpcConfiguration={subnets=[<SUBNET_ID_1>,<SUBNET_ID_2>],securityGroups=[<SECURITY_GROUP_ID>],assignPublicIp=DISABLED}' \
     --overrides file://admin-overrides.json \
     --query 'tasks[0].taskArn' --output text)

   aws ecs wait tasks-stopped --region ap-south-1 --cluster <CLUSTER> --tasks "$TASK_ARN"

   aws ecs describe-tasks --region ap-south-1 --cluster <CLUSTER> --tasks "$TASK_ARN" \
     --query 'tasks[0].containers[0].exitCode'

   rm admin-overrides.json
   ```

   Exit code `0` means the admin was created (or updated, see below). Anything else means nothing was
   changed; the reason (a weak password or a bad email) is in the task's CloudWatch log. Use the
   `subnets`, `securityGroups` and `assignPublicIp` values from step 1. A task in private subnets
   needs `assignPublicIp=DISABLED`.

4. **Change the password right away.** ECS keeps the task's overrides, including `ADMIN_PASSWORD`, in the
   task details for a while after the task stops, and anyone allowed to call `ecs:DescribeTasks` can see
   them. Sign in with the one-time password, open **Change password** (in the admin portal's sidebar, or the
   account menu), and set a new one. The one-time password then stops working, and every other session is
   signed out. (**Forgot password** on the sign-in page works too.)

The `command` override only replaces the container's `CMD`, so `tini` still runs as PID 1. The task skips
the web server's startup checks and migrations; it only connects to the database and adds or updates one user.

**It is safe to re-run.** If `ADMIN_EMAIL` already has an account (a customer, or an admin who is locked out),
the script makes it an ADMIN and sets the new password instead of failing. It also sets the account's
password-changed time, so every session that signed in before then is signed out, and it cancels any unused
forgot-password links. It keeps the existing name unless `ADMIN_NAME` is given. The log line says whether the
user was created or updated; it never prints the password. Step 4 applies here too.

To test the same thing locally against the image:

```sh
docker run --rm --network diyforests-next_default \
  -e DATABASE_URL='postgresql://<user>:<password>@diyforests-postgres:5432/<database>' \
  -e ADMIN_EMAIL=owner@example.com -e ADMIN_PASSWORD='<12+ characters>' \
  diy-forests:local npm run admin:create
```

## Listing and removing admins

Two more one-off commands, run the same way as `admin:create` (steps 1 and 3 above, with a different
overrides file). Neither needs a terminal, and neither prints a password or any other secret.

| Command                | Input         | What it does                                                                                                                                                                                                         |
| ---------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run admin:list`   | none          | Prints every admin account: email, name, created, last sign-in (all times UTC).                                                                                                                                      |
| `npm run admin:remove` | `ADMIN_EMAIL` | That account loses its admin rights and becomes a normal customer account, and every session it has is signed out at once. It refuses to remove the last admin: create the new admin first, then remove the old one. |

**List the admins.** `admin-list.json`:

```json
{ "containerOverrides": [{ "name": "<CONTAINER_NAME>", "command": ["npm", "run", "admin:list"] }] }
```

Run it with `--overrides file://admin-list.json` as in step 3. The list is in the task's CloudWatch log
(the log group in the task definition), for example:

```sh
aws logs tail <LOG_GROUP> --region ap-south-1 --since 10m
```

**Remove an admin.** `admin-remove.json`:

```json
{
  "containerOverrides": [
    {
      "name": "<CONTAINER_NAME>",
      "command": ["npm", "run", "admin:remove"],
      "environment": [{ "name": "ADMIN_EMAIL", "value": "former-admin@example.com" }]
    }
  ]
}
```

Run it with `--overrides file://admin-remove.json`. Exit code `0` means the admin was removed. `1` means
nothing was changed (the reason is in the log: no such account, not an admin, or the last admin). The account
itself is kept, with its bookings, as a customer. To make it an admin again, run `admin:create` for it.

Locally against the image, as above: `docker run ... -e ADMIN_EMAIL=... diy-forests:local npm run admin:remove`
(or `npm run admin:list` with no `ADMIN_EMAIL`). In development: `npm run admin:list`, and
`ADMIN_EMAIL=... npm run admin:remove`.

## Admin two-step sign-in

**Switched by `ADMIN_TWO_STEP`** (`on` or `off`; unset means `off`). While it is off, admins sign in with the
password only, `ADMIN_TOTP_KEY` is not required, `/account/two-factor` sends admins straight on, and the app logs
`[startup] WARNING: Admin two-step sign-in is OFF (ADMIN_TWO_STEP).` at every start. Turning it off deletes
nothing: switched back on, admins who had set it up enter codes again. Everything below applies while it is `on`.

With it on, every admin signs in with a password **and** a 6-digit code from an authenticator app (Google Authenticator,
Microsoft Authenticator, 1Password, Authy...; TOTP, 30-second codes). Customers are never asked.

- **First sign-in.** After the password, the admin sees a setup page with a QR code and the same key as text.
  They add it to the app and type one code to confirm. The page then shows **10 one-time recovery codes,
  once**: save them in a password manager. Only their hashes are stored.
- **Every later sign-in.** After the password, the admin enters the current code (or one recovery code). Until
  then no admin page, admin action or admin API works for that session, and the admin can't change the password.
  Each code works once. Five wrong codes in 15 minutes lock code entry for that account until the window ends.
- **Secrets.** Each admin's authenticator secret is stored encrypted (AES-256-GCM) with `ADMIN_TOTP_KEY`. Put
  that key in Parameter Store as a `SecureString` and pass it to the service as a secret. Changing or losing the
  key makes every stored secret unreadable: every admin then needs a reset (below) and sets up again.
- After a deploy of this version, admins who are already signed in are signed out once, and set it up on their
  next sign-in.

**Lost phone and recovery codes: `npm run admin:reset-2fa`.** It forgets that admin's authenticator secret and
recovery codes and signs out all their sessions; their next sign-in shows the setup page again. Run it as a one-off
task like the others. `admin-reset-2fa.json`:

```json
{
  "containerOverrides": [
    {
      "name": "<CONTAINER_NAME>",
      "command": ["npm", "run", "admin:reset-2fa"],
      "environment": [{ "name": "ADMIN_EMAIL", "value": "owner@example.com" }]
    }
  ]
}
```

Exit code `0` means it was reset; `1` means nothing was changed (no such account, or not an admin). It prints no
secret or code. Locally: `ADMIN_EMAIL=... npm run admin:reset-2fa`. `npm run admin:list` shows each admin's
two-step sign-in as `on` or `off`.

**Audit trail.** Admin sign-ins, refund retries, session creation, edits, closing and cancellation (with or without
refunds), support status changes, "mark reviewed", and the `admin:remove` / `admin:reset-2fa` scripts each add a
row to `AdminAuditLog` (who, what, which booking / session / support request, when). The latest 200 are on the
read-only **Admin → Activity** page. Entries are never edited or deleted by the app, and hold no secrets or codes.

## Rollback

Every deployed image stays in ECR under its commit tag, so rolling back is deploying an older tag:

```sh
aws ecr describe-images --region ap-south-1 --repository-name diy-forests \
  --query 'reverse(sort_by(imageDetails,&imagePushedAt))[:10].[imageTags[0],imagePushedAt]' --output table
```

Then use the "deploy a new image by hand" commands in
[Create or update the ECS Express service](#create-or-update-the-ecs-express-service) with that tag. Or, in GitHub, run
the Deploy workflow from the older commit (Run workflow, "Use workflow from", pick a tag or branch).

**Database migrations do not roll back.** `prisma migrate deploy` only moves forward, and an older image runs fine
against a newer schema only if the newer migrations just added things (tables, nullable columns, indexes). Every
migration in this project so far is additive. Before deploying a release that drops or renames a column, take an RDS
snapshot first:

```sh
aws rds create-db-snapshot --region ap-south-1 --db-instance-identifier <DB_INSTANCE> \
  --db-snapshot-identifier diyforests-before-<TAG>
```

Restoring that snapshot to a new instance and pointing `DATABASE_URL` at it is the full rollback; it loses every
booking made since the snapshot, so it is a last resort.

## Running the production image locally

To check the image on your own machine before pushing, against the local Postgres from `docker-compose.dev.yml`:

```sh
docker build --platform linux/amd64 -t diy-forests:local .
docker run --rm -p 127.0.0.1:3100:3000 --network diyforests-next_default --env-file tmp/prodcheck.env diy-forests:local
```

`tmp/prodcheck.env` (gitignored; make your own):

```sh
DATABASE_URL=postgresql://diyforests:<password>@diyforests-postgres:5432/diyforests_prodcheck?schema=public
NEXTAUTH_SECRET=<32+ random characters>
NEXTAUTH_URL=http://localhost:3100
AUTH_TRUST_HOST=true
LOCAL_PRODUCTION_CHECK=true
PAYMENT_GATEWAY_MODE=simulated
EMAIL_TRANSPORT=file
EMAIL_FROM=DIY Forests <bookings@diyforests.invalid>
ADMIN_TOTP_KEY=<64 hex characters: openssl rand -hex 32>
```

`LOCAL_PRODUCTION_CHECK=true` is the one documented override. It allows `PAYMENT_GATEWAY_MODE=simulated`, `EMAIL_TRANSPORT=file`
and an `http://` URL, and only when `NEXTAUTH_URL` is a `localhost` or `127.0.0.1` address; with any other URL the
container refuses to start. Never set it on AWS. Emails are written inside the container under `tmp/emails/`.
