#!/usr/bin/env bash
# Lightsail metric alarms with email notification, from your laptop (AWS CLI v2, an admin profile). Safe to re-run:
# put-alarm replaces an alarm of the same name.
#
#   ALARM_EMAIL=you@example.com INSTANCE_NAME=diyforests-web DATABASE_NAME=diyforests-db deploy/lightsail/alarms.sh
#
#   1. the email contact for the region (Lightsail sends a confirmation email: click the link once)
#   2. diyforests-cpu-high:         instance CPU above 80% for 10 minutes (two 5-minute periods)
#   3. diyforests-db-storage-low:   database free storage below 5 GB
#
# DRY_RUN=1 prints the commands instead of running them. Health of the site itself (/api/health/deep) is watched
# from outside by UptimeRobot: docs/DEPLOYMENT-LIGHTSAIL.md, "Monitoring".
set -euo pipefail

: "${ALARM_EMAIL:?set ALARM_EMAIL (where alarm emails go)}"
: "${INSTANCE_NAME:?set INSTANCE_NAME (the Lightsail instance name)}"
: "${DATABASE_NAME:?set DATABASE_NAME (the Lightsail database name)}"
REGION="${AWS_REGION:-ap-south-1}"

run() {
  if [ "${DRY_RUN:-0}" = 1 ]; then
    printf '%q ' "$@"
    echo
  else
    "$@"
  fi
}

echo "==> Email contact $ALARM_EMAIL ($REGION)"
existing=""
if [ "${DRY_RUN:-0}" != 1 ]; then
  existing="$(aws lightsail get-contact-methods --region "$REGION" --protocols Email \
    --query 'contactMethods[].contactEndpoint' --output text | tr '\t' '\n')"
fi
if grep -qxF "$ALARM_EMAIL" <<<"$existing"; then
  echo "already there"
else
  run aws lightsail create-contact-method --region "$REGION" --protocol Email --contact-endpoint "$ALARM_EMAIL"
  echo "Lightsail sent a confirmation email to $ALARM_EMAIL: open it and confirm, or no alarm email arrives."
fi

echo "==> diyforests-cpu-high: $INSTANCE_NAME CPU > 80% for 10 minutes"
run aws lightsail put-alarm --region "$REGION" --alarm-name diyforests-cpu-high \
  --monitored-resource-name "$INSTANCE_NAME" --metric-name CPUUtilization \
  --comparison-operator GreaterThanThreshold --threshold 80 \
  --evaluation-periods 2 --datapoints-to-alarm 2 --treat-missing-data notBreaching \
  --contact-protocols Email --notification-triggers ALARM OK --notification-enabled

echo "==> diyforests-db-storage-low: $DATABASE_NAME free storage < 5 GB"
run aws lightsail put-alarm --region "$REGION" --alarm-name diyforests-db-storage-low \
  --monitored-resource-name "$DATABASE_NAME" --metric-name FreeStorageSpace \
  --comparison-operator LessThanThreshold --threshold 5368709120 \
  --evaluation-periods 1 --datapoints-to-alarm 1 --treat-missing-data breaching \
  --contact-protocols Email --notification-triggers ALARM OK --notification-enabled

if [ "${DRY_RUN:-0}" != 1 ]; then
  # shellcheck disable=SC2016 # backticks are a JMESPath literal, not a shell expansion
  aws lightsail get-alarms --region "$REGION" \
    --query 'alarms[?starts_with(name, `diyforests-`)].{name:name,resource:monitoredResourceInfo.name,state:state}' \
    --output table
fi
