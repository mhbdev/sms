# Changelog

All notable changes to this project will be documented in this file.

## 0.2.5

### Patch Changes

- [#26](https://github.com/mhbdev/sms/pull/26) [`7f095ce`](https://github.com/mhbdev/sms/commit/7f095ce6c75df2c3b3ed8decbb5a04d1e6e1ac1e) Thanks [@ghaffari273](https://github.com/ghaffari273)! - Add a Faraz SMS adapter with simple, pattern, bulk, peer-to-peer, delivery-status, send-request, and inbox operations.

## 0.2.4

### Patch Changes

- [#16](https://github.com/mhbdev/sms/pull/16) [`d248189`](https://github.com/mhbdev/sms/commit/d24818936f4b5be4362f7dce72d59e4c586e5625) Thanks [@dependabot](https://github.com/apps/dependabot)! - Update the runtime Zod dependency to 4.6.7 to include upstream security fixes.

## 0.2.3

### Patch Changes

- [#12](https://github.com/mhbdev/sms/pull/12) [`1bca296`](https://github.com/mhbdev/sms/commit/1bca29622247b1f6297d57d921ecee0da83d22e8) Thanks [@mhbdev](https://github.com/mhbdev)! - Add `SmsProviderPool` with pluggable priority and weighted round-robin routing,
  provider health tracking, safe send retry/failover, and typed adapters for
  provider-specific batch operations. Send requests no longer use the legacy HTTP
  retry policy; uncertain delivery outcomes stop with an explicit pool error.

## 0.2.2

### Patch Changes

- [`5f631f4`](https://github.com/mhbdev/sms/commit/5f631f4fe7cb8e0174b4bd2749d7b5afab4ed80c) Thanks [@mhbdev](https://github.com/mhbdev)! - Fix Kavenegar outbound reporting, harden transport cancellation and bounded retry behavior, enforce provider response cardinality, and strengthen runtime input validation.

## 0.2.1

### Patch Changes

- [`e1c3d90`](https://github.com/mhbdev/sms/commit/e1c3d905dd19bc0fb7836401cb0554664e785349) Thanks [@mhbdev](https://github.com/mhbdev)! - Modernize GitHub Actions security and CI dependencies while preserving Node 20 compatibility and the existing public API.

## 0.2.0

### Minor Changes

- [`7b80018`](https://github.com/mhbdev/sms/commit/7b80018a8531fee005d76545a077184e81a6d243) Thanks [@mhbdev](https://github.com/mhbdev)! - Add provider-specific capability contracts, scheduled-pack cancellation, typed sender support for Kavenegar, and runtime rejection of unsupported cross-provider fields.

### Patch Changes

- [`7b80018`](https://github.com/mhbdev/sms/commit/7b80018a8531fee005d76545a077184e81a6d243) Thanks [@mhbdev](https://github.com/mhbdev)! - Add strict Zod 4.6.5 validation for provider configuration, requests, and API responses.

## 0.1.0

- Initial standalone release with Kavenegar and SMS.ir adapters.
