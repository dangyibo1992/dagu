# Traffic Package Usage Forecast (`trafficcheck`)

`trafficcheck` is a standalone, purely offline advisory CLI. It reads one
traffic package usage snapshot as JSON on stdin, forecasts when the current
10 TiB package will deplete, and prints a JSON recommendation on whether to
purchase a new package before that happens.

It never contacts a cloud provider, never reads credentials, and never orders
or pays for anything. A snapshot that is missing, invalid, stale, or otherwise
unusable makes the check fail closed: it prints `recommendation: "none"` with
the reason and exits nonzero, so automation never buys on bad data.

## Usage

```sh
go build -o trafficcheck ./cmd/trafficcheck
trafficcheck \
  --account "$CLOUD_ACCOUNT_ID" \
  --region cn-east-3 \
  --sku traffic_package_10tib \
  --threshold-days 7 \
  < snapshot.json
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--account` | required | Expected account ID; the snapshot `account` must equal it. |
| `--region` | required | Expected region; the snapshot `region` must equal it. |
| `--sku` | required | Expected SKU; the snapshot `sku` must equal it. |
| `--threshold-days` | `7` | Advise a purchase when depletion falls within this many days; must be positive. |

## Snapshot input

The snapshot is one JSON object with these fields, all required:

| Field | Type | Rule |
| --- | --- | --- |
| `account` | string | Must equal the expected `--account`. |
| `region` | string | Must equal the expected `--region`. |
| `sku` | string | Must equal the expected `--sku`. |
| `generated_at` | RFC 3339 timestamp | At most 24h old; at most 5 minutes in the future (clock skew tolerance). |
| `package.id` | string | Unique current package instance ID. |
| `package.bytes` | integer | Exactly `10995116277760` (10 TiB), the only supported package size. |
| `package.expires_at` | RFC 3339 timestamp | Expiry of the current package instance; must be in the future. |
| `used_bytes` | integer | Bytes already consumed; between `0` and `package.bytes`. |
| `daily_used_bytes` | array of 7 integers | The last 7 daily consumed byte totals, oldest first; each at least `0`; their sum must be positive. |
| `pending_orders` | integer | Must be `0`. |
| `unused_reserves` | integer | Must be `0`. |

Example `snapshot.json`:

```json
{
  "account": "123456789012",
  "region": "cn-east-3",
  "sku": "traffic_package_10tib",
  "generated_at": "2025-01-15T09:00:00+08:00",
  "package": {
    "id": "example-01",
    "bytes": 10995116277760,
    "expires_at": "2025-02-15T00:00:00+08:00"
  },
  "used_bytes": 8796093022208,
  "daily_used_bytes": [
    1099511627776, 1099511627776, 1099511627776, 1099511627776,
    1099511627776, 1099511627776, 1099511627776
  ],
  "pending_orders": 0,
  "unused_reserves": 0
}
```

## Advisory output

With the snapshot above, at `now = 2025-01-15T12:00:00+08:00`, the tool
prints (exit code `0`):

```json
{
  "recommendation": "purchase",
  "reason": "remaining 2199023255552 bytes at ~1099511627776 bytes/day deplete on 2025-01-17 (Asia/Shanghai), within the 7-day purchase threshold",
  "dedup_key": "61bbc901bba4c3efbf4aa6ca2ba1e861",
  "forecast_depletion_date": "2025-01-17",
  "days_left": 2,
  "daily_rate_bytes": 1099511627776,
  "remaining_bytes": 2199023255552,
  "threshold_days": 7
}
```

| Field | Meaning |
| --- | --- |
| `recommendation` | `purchase` when depletion falls within `--threshold-days`, `hold` otherwise, `none` when the check fails closed. |
| `reason` | Human-readable explanation of the recommendation. |
| `dedup_key` | Stable notification fingerprint bound to the current package; present only on `purchase` and `hold`. |
| `forecast_depletion_date` | Calendar date on which the package depletes, in `Asia/Shanghai`. |
| `days_left` | Fractional days until depletion. |
| `daily_rate_bytes` | Average daily consumption over the last 7 days. |
| `remaining_bytes` | `package.id` | string | Unique current package instance ID. |
| `package.bytes` minus `used_bytes`. |
| `threshold_days` | The configured threshold. |

A fail-closed run prints only the recommendation and the reason:

```json
{
  "recommendation": "none",
  "reason": "snapshot generated_at 2025-01-14T09:00:00+08:00 is stale (older than 24h)"
}
```

Exit codes:

| Code | Meaning |
| --- | --- |
| `0` | A valid advisory was produced (`purchase` or `hold`). |
| `1` | The check failed closed (`recommendation: "none"`). |
| `2` | Flag usage error, such as an unknown flag. |

## Fail-closed rules

The check fails closed, in this order, when:

- stdin is not exactly one JSON object, or a field cannot be parsed
- the expected account, region, or SKU is not given or does not match the
  snapshot
- the package size is missing or is not exactly 10 TiB
- the package expiry is missing or in the past
- the snapshot timestamp is missing, more than 5 minutes in the future, or
  older than 24h
- `daily_used_bytes` is not exactly 7 values, holds a negative or implausibly
  large value, or sums to zero (zero usage cannot be forecast)
- `used_bytes` is negative or larger than the package
- any pending order or unused reserve package exists: resolve or consume them
  before buying more
- `--threshold-days` is not positive

## Depletion forecast

The forecast averages the last 7 daily byte values into a daily consumption
rate, divides the remaining bytes by that rate, and adds the resulting days
to the snapshot time. The threshold uses the time remaining at evaluation. The depletion date is that moment as a calendar date in
`Asia/Shanghai` (UTC+8, no DST, so a fixed zone keeps the result independent
of host tzdata). A package with no bytes left is already depleted and always
advises a purchase with the snapshot date.

## Notification deduplication

`dedup_key` is the first 32 hex characters of a SHA-256 digest over the
package identity: account, region, SKU, instance ID, package size, and expiry. It is
deterministic, stays the same across runs while the same package is current,
and changes when a new package becomes current. Pass it to a paging or chat
tool as the alert fingerprint so repeated runs while the same package is
current collapse into one notification, and a new package raises a fresh one.

## Scheduling and notification integration

Export the snapshot from your provider console, or from your own exporter,
into the file the DAG reads; `trafficcheck` itself never fetches anything.
Run the check on a schedule and notify only when it advises a purchase:

```yaml
# Runs every morning. The forecast step exits 1 on any unusable snapshot,
# which fails the run and skips notify, so stale data is visible in the UI.
schedule: "0 9 * * *"
steps:
  - id: forecast
    run: |
      trafficcheck \
        --account "${CLOUD_ACCOUNT_ID}" \
        --region cn-east-3 \
        --sku traffic_package_10tib \
        --threshold-days 7 \
        < /var/lib/traffic/snapshot.json > forecast.json
  - id: notify
    depends: forecast
    preconditions:
      - condition: "`jq -r .recommendation forecast.json`"
        expected: purchase
    run: |
      jq -r '"purchase advised: \(.reason) (dedup_key \(.dedup_key))"' forecast.json \
        | mail -s "traffic package low" ops@example.invalid
```

Integration guidance:

- Feed the exported `dedup_key` to your notification system as the dedup or
  fingerprint field; it only changes when the current package changes.
- Treat exit code `1` as a data problem, not a traffic problem: refresh the
  snapshot instead of buying on a stale forecast.
- Keep `--threshold-days` at least as long as your purchase lead time, so the
  advisory lands before the package runs out.
