# Deploying DIY Forests on Amazon Lightsail

This is the main way to run DIY Forests in production. It is written for someone doing it for the first time: follow
the sections in order once, then use the later sections ([Deploying updates](#deploying-updates) onwards) day to
day. The older ECS Express Mode guide ([DEPLOYMENT.md](DEPLOYMENT.md)) is an alternative for larger traffic; it is
not needed here.

Placeholders: `<DOMAIN>` is the site's domain (the live site is `diyforests.com`), `<ACCOUNT_ID>` your 12-digit AWS account
id (top right of the AWS console), `<BUCKET>` the backup bucket's name, `<STATIC_IP>` the server's static IP.

Contents:

1. [How it fits together](#how-it-fits-together)
2. [Before you start](#before-you-start)
3. [Create the database](#create-the-database)
4. [Create the server](#create-the-server)
5. [Create the image repository (ECR)](#create-the-image-repository-ecr)
6. [Create the backup bucket (S3)](#create-the-backup-bucket-s3)
7. [Set up email (SES)](#set-up-email-ses)
8. [Create the server's IAM user](#create-the-servers-iam-user)
9. [Point the domain at the server](#point-the-domain-at-the-server)
10. [Set up the server](#set-up-the-server)
11. [Fill in app.env](#fill-in-appenv)
12. [First deploy](#first-deploy)
13. [First admin and two-step sign-in](#first-admin-and-two-step-sign-in)
14. [Razorpay webhook](#razorpay-webhook)
15. [Monitoring](#monitoring)
16. [Switching to live payments](#switching-to-live-payments)
17. [Deploying updates](#deploying-updates)
18. [Rollback](#rollback)
19. [Backups and restore](#backups-and-restore)
20. [Upgrading to the 4 GB plan](#upgrading-to-the-4-gb-plan)
21. [Monthly maintenance checklist](#monthly-maintenance-checklist)
22. [When something goes wrong](#when-something-goes-wrong)
23. [Files](#files)

## How it fits together

Everything is in AWS Mumbai (`ap-south-1`):

```text
visitors ──https──> Lightsail instance (Ubuntu 24.04, 2 GB, static IP)
                     ├─ caddy   ports 80/443, Let's Encrypt certificate, forwards to app:3000
                     └─ app     the DIY Forests Docker image (one container)
                                  ├──> Lightsail PostgreSQL database (private network, TLS)
                                  ├──> Amazon SES (email)       ┐ with the access key of the
                                  └── (nightly) backup ──> S3    ┘ IAM user diyforests-server
your laptop ── deploy.sh ──> builds the image ──> private ECR repository ──> pulled by the server
```

Roughly what it costs a month: instance US$12 (2 GB plan), database US$15 (1 GB standard plan), instance snapshots
about US$1-2, ECR, S3 and SES a few cents at this size. The static IP is free while attached. About US$29, close to
₹2,500 (check the Lightsail pricing page for today's prices).

What happens when the app container starts (every deploy, every reboot):

1. It checks its configuration and refuses to start, with one line per problem, if anything is wrong (a missing
   secret, a Razorpay test/live mismatch, `EMAIL_TRANSPORT` not `ses`, ...). No secret is ever printed.
2. It runs the database migrations (`prisma migrate deploy`, under a PostgreSQL lock).
3. It starts the site. Background jobs (stuck-refund check every 10 minutes, payment reconciliation every 5) start
   with it; each takes a PostgreSQL lock per run, so a restart in the middle of one is harmless and the next run
   picks up where it stopped.

## Before you start

On your laptop:

- **Git Bash** (Windows; it comes with Git for Windows) or any terminal on macOS/Linux. All commands below are run
  from the project folder (`diy-forests-next`) in that terminal.
- **Docker Desktop**, running.
- **AWS CLI v2**, logged in as an administrator of the AWS account: `aws configure` (or `aws configure sso`), region
  `ap-south-1`. Check with `aws sts get-caller-identity`.
- `openssl` (included in Git Bash) to generate secrets.
- The project's tests must pass locally (`npm test`, with the local database from `docker-compose.dev.yml`
  running): `deploy.sh` runs them before every deploy.

In AWS, switch the console to **Asia Pacific (Mumbai)** before creating anything.

## Create the database

**Lightsail → Databases → Create database**:

1. Location: **Mumbai (ap-south-1)**, any zone.
2. Database: **PostgreSQL**, the newest **16.x** offered. (If you pick another major version, set `PG_MAJOR` to it in
   the server's `.env` so backups use a matching `pg_dump`.)
3. Login credentials: **Specify login credentials**. User name `dbmasteruser`. Password: generate one with
   `openssl rand -hex 24` (letters and digits only, so it needs no escaping in a URL). Save it in your password
   manager; it goes into `app.env`.
4. Master database name: `diyforests`.
5. Plan: **Standard, 1 GB RAM** (US$15).
6. Name: `diyforests-db`. **Create database** (takes about 15 minutes).

When it is available, open it:

- **Networking → Public mode** must be **Disabled** (the default). Only Lightsail resources in Mumbai can reach it.
- **Connect** shows the **endpoint** (`ls-xxxx.xxxx.ap-south-1.rds.amazonaws.com`). Note it.
- **Backups**: automatic daily backups are on, kept 7 days, with point-in-time restore. Leave them on: they are the
  first way back, the S3 copy is the second.

## Create the server

**Lightsail → Instances → Create instance**:

1. Location: **Mumbai**, the same zone as the database if you can.
2. Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
3. SSH key: keep the **default key** and download it (**Account → SSH keys → Download** for Mumbai). Store the `.pem`
   file in `~/.ssh/` on your laptop; it opens the server, so never share or commit it.
4. Network type **Dual-stack** (IPv4 and IPv6), plan **US$12: 2 GB RAM, 2 vCPUs, 60 GB SSD**.
5. Name `diyforests-web`. **Create instance**.

Then, on the instance's page:

- **Networking → Create static IP**, attach it to `diyforests-web`. This is `<STATIC_IP>`; it never changes, even
  when you rebuild the server.
- **Networking → IPv4 firewall**: keep **SSH (22)** but click its edit icon and **Restrict to IP address**: your own
  public IP (search "what is my IP"); tick **Allow Lightsail browser SSH** if you want the browser terminal. Add
  **HTTPS (443)**. Keep **HTTP (80)** (Let's Encrypt and the http→https redirect need it). Do the same in the
  **IPv6 firewall** (or delete its SSH rule). If your IP changes, update the SSH rule, or use the browser terminal.
- **Snapshots → Automatic snapshots**: **Enable**, at a quiet hour (for example 21:00 UTC = 02:30 IST). Lightsail
  keeps the last 7 daily snapshots of the whole server.

## Create the image repository (ECR)

The image is private: it may contain the MaxMind GeoLite2 database, whose licence forbids publishing it. Never make
the repository public or push the image anywhere else.

```sh
aws ecr create-repository --region ap-south-1 --repository-name diy-forests \
  --image-tag-mutability IMMUTABLE --image-scanning-configuration scanOnPush=true
aws ecr put-lifecycle-policy --region ap-south-1 --repository-name diy-forests \
  --lifecycle-policy-text file://deploy/lightsail/ecr-lifecycle.json
```

`IMMUTABLE` means a tag (a git commit) can never be overwritten with different contents. The lifecycle rule keeps the
20 newest images and deletes older ones.

## Create the backup bucket (S3)

Pick a globally unique name, for example `diyforests-backups-<ACCOUNT_ID>`; that is `<BUCKET>`.

```sh
aws s3api create-bucket --region ap-south-1 --bucket <BUCKET> \
  --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-public-access-block --bucket <BUCKET> --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-lifecycle-configuration --bucket <BUCKET> \
  --lifecycle-configuration file://deploy/lightsail/s3-lifecycle.json
```

The lifecycle rule (`deploy/lightsail/s3-lifecycle.json`) deletes every file under `db/` **30 days** after it was
uploaded, so the bucket holds the last 30 nightly backups. Check it with
`aws s3api get-bucket-lifecycle-configuration --bucket <BUCKET>`. Leave versioning off (with versioning on, expired
files would linger as old versions). New objects are encrypted at rest by S3 automatically.

## Set up email (SES)

In the **SES console (Mumbai)**:

1. **Identities → Create identity → Domain**: `<DOMAIN>`, with **Easy DKIM** (RSA 2048). Add the three CNAME records it
   shows at your DNS provider. The identity turns **Verified** within an hour or so.
2. **Account dashboard → Request production access**. Until it is granted, SES only sends to addresses you have
   verified yourself, and customers would get no booking emails. Describe the use: transactional booking
   confirmations, password resets and support replies for a webinar booking site, no marketing. Approval usually
   takes a day.
3. Optional but good for delivery: a **custom MAIL FROM domain** and a DMARC record (`_dmarc.<DOMAIN>` TXT
   `v=DMARC1; p=none;`).

The sender in `EMAIL_FROM` must be an address at `<DOMAIN>`, for example `DIY Forests <bookings@<DOMAIN>>`.

If SES has a default configuration set on the domain (the SES setup wizard creates `my-first-configuration-set`), the
server's IAM policy must allow it too, otherwise every email fails with AccessDenied ([Create the server's IAM
user](#create-the-servers-iam-user)).

## Create the server's IAM user

The server has no AWS role (that is an ECS feature). It uses the access key of an IAM user that may do exactly
three things: send email as `<DOMAIN>`, pull the one image repository, and upload into the backup folder of the one
bucket. Nothing else: it cannot read the backups, delete anything, or see any other AWS resource.

The policy (`deploy/lightsail/iam-server-policy.json`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendEmailFromTheSiteIdentity",
      "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"],
      "Resource": [
        "arn:aws:ses:ap-south-1:<ACCOUNT_ID>:identity/<DOMAIN>",
        "arn:aws:ses:ap-south-1:<ACCOUNT_ID>:configuration-set/my-first-configuration-set"
      ]
    },
    {
      "Sid": "LogInToEcr",
      "Effect": "Allow",
      "Action": "ecr:GetAuthorizationToken",
      "Resource": "*"
    },
    {
      "Sid": "PullTheAppImageOnly",
      "Effect": "Allow",
      "Action": [
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchCheckLayerAvailability"
      ],
      "Resource": "arn:aws:ecr:ap-south-1:<ACCOUNT_ID>:repository/diy-forests"
    },
    {
      "Sid": "UploadDatabaseBackupsOnly",
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::<BUCKET>/db/*"
    }
  ]
}
```

`ecr:GetAuthorizationToken` cannot be limited to one repository (AWS issues one login token per account), but the
token only works for what the other statements allow: pulling `diy-forests`. While SES is still in the sandbox it
also checks the recipient's identity, so test emails to verified addresses may be refused by this policy until
production access is granted; that is expected.

If SES has a default configuration set on the domain (the SES setup wizard creates `my-first-configuration-set`), the
policy must allow it too, otherwise every email fails with AccessDenied: that is the second ARN in the first
statement (use your configuration set's name if it differs, or drop that line if there is none).

Create the user with the placeholders filled in:

```sh
sed -e 's/<ACCOUNT_ID>/123456789012/g' -e 's/<DOMAIN>/diyforests.com/g' -e 's/<BUCKET>/your-bucket/g' \
  deploy/lightsail/iam-server-policy.json > /tmp/diyforests-server-policy.json
aws iam create-user --user-name diyforests-server
aws iam put-user-policy --user-name diyforests-server --policy-name diyforests-server \
  --policy-document file:///tmp/diyforests-server-policy.json
aws iam create-access-key --user-name diyforests-server
```

The last command prints `AccessKeyId` and `SecretAccessKey` **once**. They go into the server's `app.env` and nowhere
else (not in a chat, not in git). If one leaks: `aws iam create-access-key` for a new one, put it in `app.env`,
restart, then `aws iam delete-access-key --user-name diyforests-server --access-key-id <old id>`.

**Your own deploy permissions.** As an administrator you can already push. If someone else deploys, give their IAM
user `deploy/lightsail/iam-deployer-policy.json` (push to `diy-forests` only) instead of admin rights.

## Point the domain at the server

The site has one main address, `<DOMAIN>` (`diyforests.com`). Other names Afforestt owns, such as
`www.diyforests.com`, `diyforest.com` (without the "s") and `www.diyforest.com`, all redirect to it: a visitor to
`https://diyforest.com/contact` lands on `https://diyforests.com/contact` (301, same path and query). Caddy gets a
separate certificate for every name.

At the DNS provider of **each** domain, add an **A** record for every name, all pointing to the static IP:

| Domain           | Type | Name                  | Value         | Becomes                   |
| ---------------- | ---- | --------------------- | ------------- | ------------------------- |
| `diyforests.com` | A    | `@` (the bare domain) | `<STATIC_IP>` | the main address          |
| `diyforests.com` | A    | `www`                 | `<STATIC_IP>` | redirects to the main one |
| `diyforest.com`  | A    | `@`                   | `<STATIC_IP>` | redirects to the main one |
| `diyforest.com`  | A    | `www`                 | `<STATIC_IP>` | redirects to the main one |

Then list the extra names, separated by spaces, in `EXTRA_ADDRESSES` in the server's `/opt/diyforests/.env` (or in
`deploy.env` before `deploy.sh setup`, which copies it there):

```sh
SITE_ADDRESS=diyforests.com
EXTRA_ADDRESSES="www.diyforests.com diyforest.com www.diyforest.com"
```

To add or remove a name later: change the DNS, edit `EXTRA_ADDRESSES`, then on the server run
`cd /opt/diyforests && docker compose up -d caddy`. (The older `WWW_ADDRESS=www.<DOMAIN>` setting still works and
means the same as listing that one name.)

Rules for these records:

- **Only A records, no AAAA (IPv6) records**, for any of the names. Docker hands IPv6 connections to the containers
  through a proxy that hides the visitor's address, so every IPv6 visitor would look like one address to the rate
  limits. Delete any existing AAAA records, and any other A records for these names (for example a registrar's
  parking page).
- **DNS first, then the name in `EXTRA_ADDRESSES`.** Caddy asks Let's Encrypt for each certificate when it starts.
  Check each name with `nslookup <name>`: it must answer `<STATIC_IP>`. A listed name whose DNS is not ready yet
  does not break the site; Caddy keeps retrying it, but Let's Encrypt limits repeated failures, so do not leave it
  failing for days.
- `NEXTAUTH_URL` stays `https://<DOMAIN>`: the app itself only ever sees the main address.

## Set up the server

Create `deploy/lightsail/deploy.env` on your laptop (gitignored) from the example and fill it in:

```sh
cp deploy/lightsail/deploy.env.example deploy/lightsail/deploy.env
```

```sh
LIGHTSAIL_HOST=<STATIC_IP>
LIGHTSAIL_USER=ubuntu
LIGHTSAIL_SSH_PORT=22
LIGHTSAIL_SSH_KEY="$HOME/.ssh/LightsailDefaultKey-ap-south-1.pem"
AWS_REGION=ap-south-1
ECR_REGISTRY=<ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com
ECR_REPOSITORY=diy-forests
SITE_ADDRESS=<DOMAIN>
EXTRA_ADDRESSES="www.diyforests.com diyforest.com www.diyforest.com"   # or ""
BACKUP_S3_URI=s3://<BUCKET>/db
```

Then:

```sh
deploy/lightsail/deploy.sh setup
```

It copies `deploy/lightsail` to the server and runs `setup-server.sh` there (about 5 minutes). The script is safe to
run again at any time; it changes only what is not set up yet:

- Docker Engine and the Compose plugin from Docker's official repository; containers come back after a reboot.
- AWS CLI v2.
- A 2 GB swap file (so a memory spike slows the server down instead of killing the app).
- Automatic security updates (`unattended-upgrades`), with an automatic reboot at **03:30 IST** when an update needs
  one.
- Firewall `ufw` allowing only 22, 80 and 443 (on top of the Lightsail firewall), and `fail2ban` banning an address
  for an hour after 5 failed SSH logins.
- Time zone UTC (the app shows Indian times itself).
- `/opt/diyforests` with `docker-compose.yml`, `caddy/Caddyfile`, the scripts, the nightly backup timer, `.env`
  (server settings, pre-filled from `deploy.env`) and `app.env` (the app's settings, `chmod 600`, still to fill in).

## Fill in app.env

Log in to the server and edit the file (it is readable only by the `ubuntu` user):

```sh
ssh -i ~/.ssh/LightsailDefaultKey-ap-south-1.pem ubuntu@<STATIC_IP>
nano /opt/diyforests/app.env
```

One `NAME=value` per line, no quotes needed, no spaces around `=`. Generate each secret on your laptop and paste it
in; never send them anywhere else. **Secret** means: anyone who has it can take over the site, the database, payments
or email. Keep a copy in your password manager.

| Name                      | Secret | What to put                                                                                                                                                                                                                                                |
| ------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | yes    | `postgresql://dbmasteruser:<db password>@<db endpoint>:5432/diyforests?schema=public&sslmode=require`. The database must not be public, and `sslmode=require` keeps the connection encrypted.                                                              |
| `NEXTAUTH_SECRET`         | yes    | `openssl rand -base64 32`. Signs every sign-in. Changing it signs everyone out and voids password-reset links.                                                                                                                                             |
| `NEXTAUTH_URL`            | no     | `https://<DOMAIN>`, no trailing slash. Used in emails and by sign-in.                                                                                                                                                                                      |
| `AUTH_TRUST_HOST`         | no     | `true`. Required: Caddy sits in front and tells the app the real host and that the visitor used https.                                                                                                                                                     |
| `TRUSTED_PROXY_HOPS`      | no     | `1` (Caddy). The visitor's address for rate limits comes from what Caddy saw. Do not change it unless you put another proxy in front.                                                                                                                      |
| `ADMIN_TWO_STEP`          | no     | `off` for launch: admins sign in with the password only. `on` requires an authenticator code as well ([Turning two-step sign-in on](#turning-two-step-sign-in-on)).                                                                                        |
| `ADMIN_TOTP_KEY`          | yes    | Only when `ADMIN_TWO_STEP=on` (leave it commented out until then). `openssl rand -hex 32`. Encrypts the admins' authenticator secrets. **Back it up**: if it is lost or changed, every admin must run `admin:reset-2fa` and set up two-step sign-in again. |
| `PAYMENT_GATEWAY_MODE`    | no     | `razorpay`. Required in production.                                                                                                                                                                                                                        |
| `RAZORPAY_ALLOW_LIVE`     | no     | `false` until you take real money ([Switching to live payments](#switching-to-live-payments)).                                                                                                                                                             |
| `RAZORPAY_KEY_ID`         | no     | Razorpay Dashboard → Account & Settings → API Keys, the **Test Mode** key (`rzp_test_...`). Also sent to browsers.                                                                                                                                         |
| `RAZORPAY_KEY_SECRET`     | yes    | The key secret shown with it (once).                                                                                                                                                                                                                       |
| `RAZORPAY_WEBHOOK_SECRET` | yes    | `openssl rand -hex 24`. You type the same value when adding the webhook in Razorpay ([Razorpay webhook](#razorpay-webhook)). Without it every webhook is rejected.                                                                                         |
| `EMAIL_TRANSPORT`         | no     | `ses`. Required in production.                                                                                                                                                                                                                             |
| `EMAIL_FROM`              | no     | `DIY Forests <bookings@<DOMAIN>>`: an address at the verified SES domain.                                                                                                                                                                                  |
| `AWS_REGION`              | no     | `ap-south-1` (SES and the backup bucket are there).                                                                                                                                                                                                        |
| `AWS_ACCESS_KEY_ID`       | yes    | The `diyforests-server` IAM user's access key id. The app sends email with it; the server scripts pull the image and upload backups with it.                                                                                                               |
| `AWS_SECRET_ACCESS_KEY`   | yes    | Its secret access key. Both must be set, or the app refuses to start.                                                                                                                                                                                      |
| `SUPPORT_INBOX_EMAIL`     | no     | Where contact-form messages go (default `clients@afforestt.com`).                                                                                                                                                                                          |

Never set `LOCAL_PRODUCTION_CHECK` on the server (it is only for running the image on a laptop; with a real domain
the app refuses to start). The image sets `NODE_ENV`, `PORT` and `HOSTNAME` itself.

Also check `/opt/diyforests/.env` (server settings, not secret): `APP_IMAGE`, `SITE_ADDRESS`, `EXTRA_ADDRESSES`,
`PG_MAJOR`, `BACKUP_S3_URI`, `BACKUP_KEEP_LOCAL`, `BACKUP_HEARTBEAT_URL`. Leave `APP_TAG` and `PREVIOUS_TAG` alone:
deploys set them.

## First deploy

From your laptop, with everything committed:

```sh
deploy/lightsail/deploy.sh
```

It:

1. runs the tests (`npm test`; `SKIP_TESTS=1` skips them, which you should not need);
2. builds the image for `linux/amd64`, tagged with the first 12 characters of the git commit, and pushes it to ECR
   (a tag that is already in ECR is not built again). If `data/GeoLite2-City.mmdb` exists it goes into the image;
3. copies `docker-compose.yml`, the Caddyfile and the server scripts to `/opt/diyforests` (never `app.env`/`.env`);
4. on the server: logs in to ECR, pulls the image, logs out, starts it (Caddy too, the first time), waits until
   `/api/health/deep` answers 200, and prints the running version, for example
   `[release] running ...diy-forests:3f2a9c1b7d04 (commit 3f2a9c1b..., built 2027-01-05T10:12:00Z)`.

The first start also creates every database table (migrations) and Caddy gets the certificate (up to a minute).
Then open `https://<DOMAIN>`. The padlock should show a Let's Encrypt certificate, and `http://<DOMAIN>` should
redirect to it.

If it stops with "the new version is NOT healthy", it prints the app's last log lines; almost always a line in
`app.env` (the startup check names it). Fix it on the server, then run `deploy/lightsail/deploy.sh` again.

## First admin and two-step sign-in

Admins can only be created on the server, never through the website:

```sh
ssh -i ~/.ssh/LightsailDefaultKey-ap-south-1.pem ubuntu@<STATIC_IP>
/opt/diyforests/admin.sh admin:create
```

It asks for the email, a name and the password (twice, hidden; at least 12 characters). The password is never shown
or stored in the shell history. Then sign in at `https://<DOMAIN>/account/sign-in` with that email and password.

**Two-step sign-in is off for launch** (`ADMIN_TWO_STEP=off` in `app.env`): the password alone opens the admin
portal, so give each admin a long, unique password. The app prints one line at every start while it is off:
`[startup] WARNING: Admin two-step sign-in is OFF (ADMIN_TWO_STEP).` Admin sign-ins are still recorded in
**Admin → Activity**, and the role is still checked on every admin request (`admin:remove` locks someone out at
once).

### Turning two-step sign-in on

1. On your laptop: `openssl rand -hex 32`. Save the value in your password manager (losing it later means every
   admin has to set up again).
2. On the server, in `/opt/diyforests/app.env`: set `ADMIN_TOTP_KEY=<that value>` (uncomment the line) and
   `ADMIN_TWO_STEP=on`.
3. From your laptop: `deploy/lightsail/deploy.sh restart`. The startup warning line is gone.
4. Every admin is signed out of the admin portal and signs in again. At that sign-in:
   - The **two-step setup** page shows a QR code. Scan it with an authenticator app (Google Authenticator,
     Microsoft Authenticator, 1Password, ...) and type the 6-digit code.
   - Save the **10 recovery codes** it shows once (password manager or printed). Each works once if the phone is
     lost.

   An admin who had set it up before (it was on earlier, with the same `ADMIN_TOTP_KEY`) just enters a code.

From then on every admin sign-in asks for the code. To turn it off again, set `ADMIN_TWO_STEP=off` and restart;
nothing is deleted, so turning it back on later asks for the same authenticators.

The other admin commands, all on the server:

```sh
/opt/diyforests/admin.sh admin:list                 # every admin, last sign-in, 2FA set up or not
/opt/diyforests/admin.sh admin:remove               # asks for the email; that account becomes a normal customer
/opt/diyforests/admin.sh admin:reset-2fa            # lost phone and recovery codes: set up again at next sign-in
```

`admin:remove` refuses to remove the last admin. Each command runs once in a temporary container of the current
image; `admin:remove` and `admin:reset-2fa` are recorded in Admin → Activity as done from the "command line".

## Razorpay webhook

Razorpay Dashboard (Test Mode first) → **Account & Settings → Webhooks → Add New Webhook**:

- **Webhook URL:** `https://<DOMAIN>/api/webhooks/razorpay`
- **Secret:** the value of `RAZORPAY_WEBHOOK_SECRET` from `app.env`
- **Active events:** `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, `refund.failed`

Make a test booking with a Razorpay test card; it should be confirmed within seconds, and Razorpay's webhook page
shows the delivery as successful. If a webhook is ever lost, the app asks Razorpay about unpaid bookings every
5 minutes anyway.

## Monitoring

Three things watch the site. Set up all three; they are free or included in the Lightsail price.

### UptimeRobot: is the site up and can it reach the database?

`https://<DOMAIN>/api/health/deep` answers `200 {"ok":true}` when the app is running **and** the database answers
within 2 seconds, otherwise `503`. Check it from outside with [UptimeRobot](https://uptimerobot.com) (free plan):

1. Sign up, then **Add New Monitor**.
2. Monitor type **HTTP(s)**. Friendly name `DIY Forests`. URL `https://<DOMAIN>/api/health/deep`.
3. Monitoring interval **5 minutes** (the free plan's shortest).
4. Under **Alert contacts**, tick your email (UptimeRobot verifies it first).
5. **Create Monitor**. It turns green within a few minutes.

An alert means visitors cannot book. Start with `deploy/lightsail/deploy.sh status` from your laptop, then
[When something goes wrong](#when-something-goes-wrong).

### Lightsail alarms: CPU and database storage

Two alarms, both emailing you:

| Alarm                       | Watches                           | Fires when                                       |
| --------------------------- | --------------------------------- | ------------------------------------------------ |
| `diyforests-cpu-high`       | the instance's CPU utilisation    | above 80% for 10 minutes (two 5-minute readings) |
| `diyforests-db-storage-low` | the database's free storage space | below 5 GB                                       |

From your laptop (AWS CLI logged in as an administrator), with the names you gave the instance and the database:

```sh
ALARM_EMAIL=<YOUR_EMAIL> INSTANCE_NAME=diyforests-web DATABASE_NAME=diyforests-db deploy/lightsail/alarms.sh
```

It creates the email contact (Lightsail sends a confirmation email: **click the link**, or no alarm email ever
arrives) and both alarms. Re-running it is safe. `DRY_RUN=1` in front prints the commands without running them.

The same in the console:

1. **Lightsail → Account (top right) → Account → Notifications**: add your email for **Asia Pacific (Mumbai)**
   and confirm it.
2. **Instances → diyforests-web → Metrics → CPU utilization → Add alarm**: "Greater than or equal to 80 percent",
   "2 times within the last 2 data points" (10 minutes), email notification on.
3. **Databases → diyforests-db → Metrics → Free storage space → Add alarm**: "Less than or equal to 5 GB", 1 of 1
   data points, email notification on.

A CPU alarm on its own is not an emergency: the 2 GB plan has burstable CPU, and a busy evening may trip it. If it
fires often, or the site gets slow, move to the 4 GB plan ([Upgrading to the 4 GB plan](#upgrading-to-the-4-gb-plan)).

### Backup heartbeat: did last night's backup run?

The nightly backup writes a line to `/opt/diyforests/logs/backup.log`, but nobody reads a log on a server that
works. To get an email when a backup fails **or does not run at all**, use a free
[healthchecks.io](https://healthchecks.io) check:

1. Sign up, **Add Check**. Schedule: **Cron** `0 2 * * *`, time zone **Asia/Kolkata**, grace time **1 hour**.
2. Copy its ping URL (`https://hc-ping.com/<uuid>`).
3. On the server, in `/opt/diyforests/.env`: `BACKUP_HEARTBEAT_URL=https://hc-ping.com/<uuid>`.
4. Test: `sudo systemctl start diyforests-backup`, then the check turns green.

The backup pings that URL after a good backup and `<url>/fail` after a failed one; if no ping arrives by 03:00 IST,
healthchecks.io emails you.

## Switching to live payments

Only once Razorpay has activated the account (KYC done) and a test booking, cancellation and refund all worked:

1. Razorpay Dashboard → switch to **Live Mode** → **API Keys → Generate Key**. Note the key id (`rzp_live_...`) and
   secret.
2. Still in Live Mode, **Webhooks → Add New Webhook**: the same URL and events as in Test Mode, and a new secret
   (`openssl rand -hex 24`).
3. On the server, in `/opt/diyforests/app.env`, change all four lines together:

   ```sh
   RAZORPAY_ALLOW_LIVE=true
   RAZORPAY_KEY_ID=rzp_live_...
   RAZORPAY_KEY_SECRET=<live key secret>
   RAZORPAY_WEBHOOK_SECRET=<the live webhook's secret>
   ```

4. From your laptop: `deploy/lightsail/deploy.sh restart`. On the server,
   `docker compose -f /opt/diyforests/docker-compose.yml logs app | grep payments` shows
   `[startup] payments: razorpay live (REAL MONEY)`.
5. Make one real booking with a small amount and refund it from Admin.

The app refuses to start if the switch and the key do not match (a live key without `RAZORPAY_ALLOW_LIVE=true`, or
the switch with a test key), so real money cannot be taken by accident. If `restart` reports the app unhealthy, the
log lines it prints name the line to fix. To go back to test payments, restore the four test values and restart.

## Deploying updates

Commit your change, then from the project folder:

```sh
deploy/lightsail/deploy.sh
```

Same steps as the [first deploy](#first-deploy). Visitors notice nothing: while the app container is replaced
(10-20 seconds), Caddy holds incoming requests for up to 30 seconds instead of answering with an error. New database
migrations run as the new version starts. Other commands:

```sh
deploy/lightsail/deploy.sh status     # what is running, the previous version, database health
deploy/lightsail/deploy.sh restart    # after editing app.env on the server
deploy/lightsail/deploy.sh rollback   # back to the previous version (next section)
```

`deploy.sh` refuses to run with uncommitted changes, because the image is named after the commit. Old images are
deleted from the server automatically (it keeps the current and the previous one), so the disk does not fill up;
ECR keeps the newest 20.

## Rollback

```sh
deploy/lightsail/deploy.sh rollback
```

switches the server back to the previous version in one command (its image is still on the server) and waits until
it is healthy. Running it again switches forward again. To go further back, pick a tag from ECR and deploy it on the
server:

```sh
aws ecr describe-images --region ap-south-1 --repository-name diy-forests \
  --query 'reverse(sort_by(imageDetails,&imagePushedAt))[:10].[imageTags[0],imagePushedAt]' --output table
ssh -i ~/.ssh/LightsailDefaultKey-ap-south-1.pem ubuntu@<STATIC_IP> /opt/diyforests/release.sh deploy <tag>
```

**Database migrations do not roll back.** An older version runs fine on a newer schema only if the newer migrations
just added things (tables, nullable columns, indexes), which is true of every migration so far. Before deploying a
release that drops or renames a column, take a database snapshot: **Lightsail → Databases → diyforests-db →
Snapshots → Create snapshot**.

## Backups and restore

Three layers, newest first:

| What                              | Where                                    | Kept     | Restores                     |
| --------------------------------- | ---------------------------------------- | -------- | ---------------------------- |
| Lightsail database backups        | Lightsail, automatic                     | 7 days   | any minute in those 7 days   |
| Nightly `pg_dump` (02:00 IST)     | S3 `s3://<BUCKET>/db/YYYY-MM-DD.dump.gz` | 30 days  | that night's state           |
| The same dumps, on the server     | `/opt/diyforests/backups/`               | newest 3 | that night's state, fastest  |
| Instance snapshots (whole server) | Lightsail, automatic                     | 7 days   | the server, not the database |

The nightly backup runs `pg_dump` in a temporary `postgres:16` container, checks the file (complete gzip, readable
table of contents), uploads it, keeps the newest 3 locally and logs one line:

```sh
tail -5 /opt/diyforests/logs/backup.log               # OK ... / FAILED ...
systemctl list-timers diyforests-backup.timer         # when it runs next
sudo systemctl start diyforests-backup                # run one now
journalctl -u diyforests-backup -n 30                 # details of the last runs
```

**Check a backup (do this monthly).** Restore the newest local dump into a scratch database next to the real one,
compare the counts with the site, delete the copy:

```sh
cd /opt/diyforests
./restore-db.sh backups/$(ls backups | tail -1)        # -> database diyforests_restore_check, prints row counts
./restore-db.sh --drop diyforests_restore_check
```

`restore-db.sh` never touches the database the app uses: it refuses that name.

**Restoring the site after data loss.** First choice: Lightsail's own backups. **Databases → diyforests-db →
Backups → Create new database** from a point in time just before the problem. When it is available, put its endpoint
into `DATABASE_URL` in `app.env` and run `deploy/lightsail/deploy.sh restart`.

If the Lightsail backups cannot help (the database was deleted, or the problem is older than 7 days), use a dump.
The server's IAM user may only upload backups, so download one with your own AWS login:

```sh
aws s3 cp s3://<BUCKET>/db/2027-01-05.dump.gz .                               # on your laptop
scp -i ~/.ssh/LightsailDefaultKey-ap-south-1.pem 2027-01-05.dump.gz ubuntu@<STATIC_IP>:/opt/diyforests/backups/
ssh -i ~/.ssh/LightsailDefaultKey-ap-south-1.pem ubuntu@<STATIC_IP>
cd /opt/diyforests && ./restore-db.sh backups/2027-01-05.dump.gz diyforests_restored
```

Check the counts, then in `app.env` change the database name at the end of `DATABASE_URL` from `/diyforests?` to
`/diyforests_restored?` and run `deploy/lightsail/deploy.sh restart`. Everything after the dump (bookings, payments,
sign-ups) is missing: compare Razorpay's payments since that night with the bookings and contact those customers.

## Upgrading to the 4 GB plan

When the CPU alarm fires often or the site feels slow, move to the next plan (4 GB RAM, 2 vCPUs, 80 GB; US$24). The
database is separate and is not touched. About a minute of downtime while the static IP moves.

1. **Instances → diyforests-web → Snapshots → Create snapshot**, name `diyforests-web-before-4gb`. Wait until it is
   available.
2. On the snapshot, **⋮ → Create new instance**: same zone, the **4 GB** plan, name `diyforests-web-4gb`. Its
   containers start by themselves (same files, same `app.env`, same certificate).
3. On the new instance, **Networking**: recreate the firewall rules from [Create the server](#create-the-server)
   (SSH restricted to your IP, HTTP, HTTPS; IPv4 and IPv6), and enable **automatic snapshots**.
4. **Networking → Static IPs → `<the static IP>` → Detach**, then **Attach** it to `diyforests-web-4gb`. DNS and
   `deploy.env` stay the same.
5. Check `https://<DOMAIN>` and `deploy/lightsail/deploy.sh status`. Re-run `alarms.sh` with
   `INSTANCE_NAME=diyforests-web-4gb`.
6. After a few quiet days: stop and delete the old instance (and its old CPU alarm). Keep the snapshot a while.

Going back down works the same way, to a smaller plan from a snapshot (the new disk must not be smaller than the
data on it).

## Monthly maintenance checklist

About 20 minutes, on the first working day of the month:

- [ ] **UptimeRobot** green; any alerts last month explained.
- [ ] **Backups**: `tail -5 /opt/diyforests/logs/backup.log` all `OK`; `aws s3 ls s3://<BUCKET>/db/` shows about 30
      files; the healthchecks.io check is green; do the restore check from
      [Backups and restore](#backups-and-restore).
- [ ] **Lightsail**: automatic instance snapshots and database backups are on, with recent dates.
- [ ] **Server updates** (security updates install themselves; this covers the rest, including Docker):
      `sudo apt update && sudo apt full-upgrade -y`, then `sudo reboot` if `/var/run/reboot-required` exists. The site
      comes back by itself within a minute.
- [ ] **Caddy**: `cd /opt/diyforests && docker compose pull caddy && docker compose up -d caddy`.
- [ ] **Disk**: `df -h /` below 70% (`docker system df` shows what Docker uses).
- [ ] **Admins**: `/opt/diyforests/admin.sh admin:list`: everyone still needs access (and, once two-step sign-in
      is on, everyone has 2FA on). Glance at **Admin → Activity** for anything unexpected.
- [ ] **SSH**: `sudo fail2ban-client status sshd` (bans are normal: bots); the Lightsail SSH rule still lists only your
      IP.
- [ ] **SES**: Account dashboard bounce and complaint rates low (under 2% and 0.1%).
- [ ] **Code**: `npm audit --omit=dev` in the project; deploy dependency updates like any change.

## When something goes wrong

Start with `deploy/lightsail/deploy.sh status`, then on the server `cd /opt/diyforests` and:

| Symptom                             | Look at                                                   | Usual cause and fix                                                                                                                                                                                         |
| ----------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site down, or 502                   | `docker compose ps`, `docker compose logs --tail 80 app`  | The app refused to start: the first lines name the problem in `app.env`. Fix it, `deploy.sh restart`. A bad release: `deploy.sh rollback`.                                                                  |
| `/api/health/deep` 503, site up     | Lightsail → Databases → status; `docker compose logs app` | Database stopped, under maintenance, or out of storage; or a wrong `DATABASE_URL`.                                                                                                                          |
| Certificate warning in the browser  | `docker compose logs caddy`                               | DNS for that name (main or extra) does not point at `<STATIC_IP>` yet, or port 80/443 closed in the Lightsail firewall. Caddy retries by itself; Let's Encrypt limits repeated failures, so fix, then wait. |
| Customers get no emails             | `docker compose logs app \| grep -i email`                | SES still in the sandbox, `EMAIL_FROM` not at the verified domain, or the IAM key wrong/deleted.                                                                                                            |
| Payments not confirmed              | Razorpay → Webhooks → recent deliveries                   | Webhook secret differs from `RAZORPAY_WEBHOOK_SECRET`, or the URL is wrong. The 5-minute reconciliation still confirms paid bookings.                                                                       |
| Cannot SSH in                       | Lightsail → Networking → IPv4 firewall                    | Your IP changed: update the SSH rule, or use the browser terminal (Connect using SSH).                                                                                                                      |
| Disk full                           | `df -h /`, `docker system df`                             | `docker image prune -a` (keeps images in use); container logs are already capped at 50 MB each.                                                                                                             |
| Slow, or the app restarts by itself | `free -h`, `docker stats --no-stream`, the CPU metric     | Not enough memory or CPU for the traffic: [Upgrading to the 4 GB plan](#upgrading-to-the-4-gb-plan).                                                                                                        |
| Backup FAILED in the log            | `journalctl -u diyforests-backup -n 50`                   | Database unreachable, `BACKUP_S3_URI` wrong, or the IAM key or bucket policy changed.                                                                                                                       |

## Files

Everything for this setup is in `deploy/lightsail/`:

| File                                                 | Runs on | What it is                                                                    |
| ---------------------------------------------------- | ------- | ----------------------------------------------------------------------------- |
| `deploy.sh`                                          | laptop  | deploy, rollback, restart, status, setup                                      |
| `deploy.env.example`                                 | laptop  | template for `deploy.env` (gitignored): server address, SSH key, ECR registry |
| `alarms.sh`                                          | laptop  | creates the Lightsail alarms                                                  |
| `setup-server.sh`                                    | server  | one-time server setup (safe to re-run)                                        |
| `docker-compose.yml`, `Caddyfile`                    | server  | the app and Caddy (`/opt/diyforests/`, `/opt/diyforests/caddy/`)              |
| `app.env.example`, `server.env.example`              | server  | templates for `/opt/diyforests/app.env` and `.env`                            |
| `server/release.sh`                                  | server  | switches versions; `deploy.sh` calls it                                       |
| `server/admin.sh`                                    | server  | `admin:create`, `admin:list`, `admin:remove`, `admin:reset-2fa`               |
| `server/backup-db.sh`, `server/restore-db.sh`        | server  | nightly backup, restore into a scratch database                               |
| `server/diyforests-backup.service`, `.timer`         | server  | runs the backup at 02:00 IST                                                  |
| `iam-server-policy.json`, `iam-deployer-policy.json` | AWS     | the server's IAM user; an optional deploy-only user                           |
| `ecr-lifecycle.json`, `s3-lifecycle.json`            | AWS     | keep 20 images; delete backups after 30 days                                  |
