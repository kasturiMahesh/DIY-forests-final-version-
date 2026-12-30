# Deploying DIY Forests on Amazon Lightsail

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
