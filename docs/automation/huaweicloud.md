# Huawei Cloud credentials

Create a Secret in the workflow's workspace. For a consumer that expects the previous JSON payload, store the fields `accountId`, `ak` and `sk` together in one Secret. Use the Secret's reference in the DAG.

```yaml
secrets:
  - name: HW_BSS
    ref: huawei-billing
```

Replace `huawei-billing` with the saved reference. Dagu resolves it at run time and exposes the value through `HW_BSS`. Keep credentials out of Git and logs.

Before upgrading, migrate any workflows that use `provider: huaweicloud`. The dedicated Operations integration has been retired. Existing entries stay encrypted and are not copied to the workspace. The generic reference does not perform an IAM account lookup. Verify the account ID and permissions before using a new Secret.
