# Changelog

## [Unreleased]

## [0.87.4] - 2026-12-06

## [0.87.3] - 2026-12-05

## [0.87.2] - 2026-12-05

## [0.87.1] - 2026-12-05

## [0.87.0] - 2026-11-30

## [0.86.3] - 2026-11-24

## [0.86.2] - 2026-11-23

## [0.86.1] - 2026-11-23

## [0.86.0] - 2026-11-23

## [0.85.3] - 2026-11-21

### Changed

- Published to the public npm registry as `@bramburn/qi-telemetry` at `0.85.1`, the first release under the `@bramburn` scope.

## [0.85.0-b1] - 2026-09-14

## [0.84.5] - 2026-08-30

### Added

- Added `SentryTelemetryContext`, a Sentry-backed adapter that implements the existing `TelemetryContext` contract, captures exceptions and messages, and emits Sentry `event` and `transaction` envelopes through a caller-supplied transport. The adapter has no runtime dependencies; the transport is injected so packages without HTTP client dependencies can wire their own.
- Added `parseSentryDsn` to extract protocol, public key, host, optional port, path, and project id from a Sentry DSN string.

## [0.84.4] - 2026-08-28

## [0.84.3] - 2026-08-24

## [0.84.2] - 2026-08-14

## [0.84.1] - 2026-08-07

## [0.84.0] - 2026-08-06

### Added

- Added the callback-based telemetry context contract, shared no-op context, deterministic in-memory reference adapter, reusable adapter conformance suite, typed serializable schema utilities, and multi-schema typed span starters with explicit child propagation.
