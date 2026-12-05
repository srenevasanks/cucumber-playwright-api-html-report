# Capture, privacy and investigation settings

Text and binary API bodies are captured automatically. There is no hidden 4 KiB string limit or 100-item JSON limit. Resource limits are configurable and every omitted, truncated, disabled or unavailable payload is labelled in the report.

| Setting                                     | Default        | Meaning                                                                                                                                                                                        |
| ------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxBodyBytes`                              | 8 MiB          | Original body/file-part byte budget; oversized content is explicitly omitted.                                                                                                                  |
| `maxExchangeBytes`                          | 32 MiB         | Detailed evidence attachment budget; capped exchanges retain a compact summary where possible.                                                                                                 |
| `maxEvidenceBytes`                          | 128 MiB        | Collector/scope evidence budget; omissions are reported.                                                                                                                                       |
| `maxRecords`                                | 10,000         | Evidence record budget for the relevant collector/scope.                                                                                                                                       |
| `maxDepth`                                  | 128            | Structured-value depth; reaching the limit produces a visible marker.                                                                                                                          |
| `maxCollectionItems`                        | No item cutoff | Optional explicit collection limit with omitted-item markers.                                                                                                                                  |
| `textBodies`, `binaryBodies`                | `true`         | Set either to `false` to disable that body representation.                                                                                                                                     |
| `bodies`, `requestBodies`, `responseBodies` | `true`         | Disable all, request or response body capture.                                                                                                                                                 |
| `redact`                                    | `true`         | Automatic sensitive-field/text redaction.                                                                                                                                                      |
| `errorDetails`                              | `false`        | Opt in to sanitized exception messages; otherwise raw messages are explicitly withheld for privacy. Native outcomes, observed SDK error codes and supported assertion values remain available. |

Set a byte limit to `0` to disable that byte limit. Increase the exchange/evidence budgets along with the body budget when investigating larger payloads. These settings control report evidence and do not change the SDK's actual response or test assertions.

Merge settings into the existing Cucumber `formatOptions.apiReport`, or Playwright/BDD `metadata.apiReport`, for example:

```js
apiReport: {
  maxBodyBytes: 32 * 1024 * 1024,
  maxExchangeBytes: 96 * 1024 * 1024,
  maxEvidenceBytes: 512 * 1024 * 1024,
  errorDetails: true,
  sensitiveKeys: ['clientSecret'],
  secretValues: [process.env.API_TOKEN].filter(value => typeof value === 'string' && value.length > 0)
}
```

Raw viewing, downloads, comparisons and cURL use the same sanitized evidence. JSON reserialization, charset decoding and privacy transformations are disclosed. `redact: false` disables the built-in field/text rules; explicitly configured `secretValues` and `sensitiveKeys` still apply, and URL user credentials are never stored. Binary bytes are opaque: known literal secrets cause binary omission, but unknown, encoded or compressed secrets cannot be identified reliably. Disable binary capture for content that must not be embedded and review reports before sharing them.

Request information comes from public SDK options and supplied context defaults. Implicit cookies, generated multipart boundaries and wire headers are not invented. APIRequestContext exposes the final buffered response, not interim 1xx, redirect-hop exchanges, DNS/TLS/socket phases or individual stream chunks. Initial and returned response URLs are retained. Public native assertion/operation spans are preserved where the runner supplies them; unsupported matcher operands remain unavailable.

ReadStreams and custom/accessor-based request serializers cannot be inspected safely without consuming them or changing execution. They are explicitly unavailable while original requests run unchanged. Supported multipart buffers/Files are captured; other upload sources retain an explicit limitation. cURL provides POSIX and PowerShell formats. Binary/file replay requires downloading the captured files first, replacing redacted values and reviewing any partial-replay warnings.
