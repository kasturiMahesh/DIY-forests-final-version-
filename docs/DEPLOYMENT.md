# Deploying DIY Forests to AWS

<!-- The full guide (environment variables, image build, IAM, rollback, GitHub Actions) is added in Part 8. -->

## Creating the first admin

Admins can only be created with `npm run admin:create`. There is no web page or API for it. In the
container, the script reads its input from environment variables, so it needs no terminal:

| Variable         | Required | Notes                                                                 |
| ---------------- | -------- | --------------------------------------------------------------------- |
| `ADMIN_EMAIL`    | yes      | Lower-cased before saving. The script stops if a user with it exists. |
| `ADMIN_PASSWORD` | yes      | At least 12 characters (the same rule as sign-up). Never printed.     |
| `ADMIN_NAME`     | no       | Display name.                                                         |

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

   Exit code `0` means the admin was created. Anything else means nothing was created; the reason (a weak
   password, a bad email, or the user already exists) is in the task's CloudWatch log. Use the
   `subnets`, `securityGroups` and `assignPublicIp` values from step 1. A task in private subnets
   needs `assignPublicIp=DISABLED`.

4. **Change the password right away.** ECS keeps the task's overrides, including `ADMIN_PASSWORD`, in the
   task details for a while after the task stops, and anyone allowed to call `ecs:DescribeTasks` can see
   them. Sign out, use **Forgot password** on the sign-in page with the admin email, and set a new password.
   The one-time password then stops working.

The `command` override only replaces the container's `CMD`, so `tini` still runs as PID 1. The task skips
the web server's startup checks and migrations; it only connects to the database and adds one user.

To test the same thing locally against the image:

```sh
docker run --rm --network diyforests-next_default \
  -e DATABASE_URL='postgresql://<user>:<password>@diyforests-postgres:5432/<database>' \
  -e ADMIN_EMAIL=owner@example.com -e ADMIN_PASSWORD='<12+ characters>' \
  diy-forests:local npm run admin:create
```
