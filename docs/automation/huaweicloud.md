# Huawei Cloud account credentials

On the local server, open Administration → Settings → Huawei Cloud. An administrator
can store one long-term AK/SK pair. Use the Huawei Cloud account name, not an IAM
username. Test connection signs a read-only request to the China IAM endpoint
(`GET https://iam.myhuaweicloud.com/v3/auth/domains`). It checks the account
name and does not persist the draft. Enable and save separately. Test billing
permissions by running the read-only workflow.

Both keys are write-only. Leave both blank to keep the saved pair or enter both
to rotate. A change of account requires both keys. Disable or delete the entry
to prevent future resolutions. The encrypted operations store requires the
server's operations key and persistent data directory.

```yaml
secrets:
  - name: HW_BSS
    provider: huaweicloud
    key: example-account
steps:
  - name: query
    run: python3 -I -B /workflows/eip_usage.py
```

The provider verifies the configured name against IAM on each run and supplies
one JSON secret with fields `accountId`, `ak`, and `sk`. The account ID comes
from IAM. No CloudTools fallback is used. Read the secret from the process
environment, pin the expected account ID in the consumer, and never print the
JSON or its fields. Only trusted workflows should have access. Use a dedicated
read-only IAM user for metering. No order or payment access is required.
