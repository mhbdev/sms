# Capability matrix

The package keeps the portable contracts small and exposes provider-specific
operations on the concrete clients where the upstream APIs differ.

| Capability             | Kavenegar                                                                           | SMS.ir                                                                                                | Faraz SMS                                             |
| ---------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Raw message            | `sendMessage`                                                                       | `sendMessage`                                                                                         | `sendMessage`                                         |
| Template/verify        | `sendTemplate` with ordered tokens                                                  | `sendTemplate` with numeric template ID and named parameters                                          | `sendTemplate` with pattern code and named attributes |
| Bulk delivery          | `sendBulk`                                                                          | `sendBulk`                                                                                            | `sendBulk`                                            |
| Per-recipient delivery | `sendArray`                                                                         | `sendLikeToLike`                                                                                      | `sendLikeToLike`                                      |
| Scheduling             | `sendAt` on raw/bulk messages                                                       | `sendAt` on bulk/like-to-like messages                                                                | `sendAt` on raw/bulk/like-to-like messages            |
| Scheduled cancellation | `SmsMessageScheduler.cancelScheduled` by message IDs                                | `SmsPackScheduler.cancelScheduledPack` by pack ID; `cancelScheduled` remains as a compatibility alias | Not provided by the documented REST surface           |
| Delivery status        | `getDeliveryStatus`, `getStatusByLocalId`                                           | `getMessageStatus`, `getDeliveryStatus`                                                               | `getSendRequestItems`, `getDeliveryStatus`            |
| Outbound reporting     | `getSentMessages`, `listSentMessages`, `getLatestSentMessages`, `countSentMessages` | `listPacks`, `getPack`                                                                                | `listSendRequests`, `getSendRequest`                  |
| Inbound SMS            | `getReceivedMessages`, `countReceivedMessages`                                      | Not provided by the documented REST surface                                                           | `getReceivedMessages`                                 |

All provider clients accept an injected `fetcher`, timeout, custom base URL,
additional headers, and an optional retry policy. Retry is disabled unless
`retry.maxAttempts` is explicitly configured.

Send requests are never replayed by the provider HTTP transport. The
`SmsProviderPool` owns safe retry/failover decisions, stopping on uncertain
delivery outcomes. See the README's provider-pool section for routing strategies,
health management, and typed adapters.

The capability contracts are generic. This keeps provider-specific request and
result types precise while allowing shared code to depend on
`SmsMessageSender`, `SmsTemplateSender`, `SmsBulkSender`,
`SmsDeliveryStatusReader`, `SmsMessageScheduler`, or `SmsPackScheduler` as
appropriate. SMS.ir and Faraz SMS raw and bulk inputs deliberately omit
Kavenegar-only `sender`, `localId`, and `tag` fields; Zod rejects those fields
at runtime too. For Faraz SMS, `getDeliveryStatus` reads the first page of
`/ws/v1/send_request/{id}/items` per send-request ID; use `getSendRequestItems`
with `page` and `limit` to inspect multi-page bulk sends.
