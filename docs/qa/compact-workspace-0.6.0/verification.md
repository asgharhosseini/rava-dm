# Rava 0.6.0 verification

11 mocked-bridge Playwright UI tests passed, including global scope independent of search, queue controls, sorting, fixed-ID cleanup, cancellation, focus and narrow Persian RTL. 27 extension tests and three utility tests passed. 26 Rust core integration tests and two updater tests passed; the four Native Messaging tests separately verify framing, request preservation and origin rejection. Real media fixtures are locally generated silent test patterns. Clippy is run with warnings denied.

Queue tests cover checkpointed active transfers, other queues continuing, future jobs held, restart persistence, stale settings forms, scheduled timestamps and completed-file preservation. Browser source fixtures block or locally fulfill every external request. These are not live YouTube success tests. The outstanding HTTP 403 case remains unresolved.

Installer generation, publication and installed-Windows verification are recorded separately after completion. macOS installer generation in CI does not constitute a manual macOS installation/UI test.
