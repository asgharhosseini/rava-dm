# Security policy

Please use GitHub's private vulnerability reporting for sensitive issues when available. Do not post source URLs with tokens, browser cookies, credentials, personal download history or signing keys in a public issue. For ordinary bugs, use the public issue template with redacted logs.

Rava 0.1.x is preproduction software. No penetration test or independent security audit is claimed. The browser bridge has an OS/browser allowlist plus an app-side caller allowlist, strict fields, 64 KiB framed messages and HTTP(S) URL validation. Content-page messages cannot directly call the native host. Automatic capture defaults off; private-mode downloads are excluded.

The frontend loads bundled assets under a CSP. Folder opening uses a stored user-selected directory, and support links are fixed HTTPS destinations. Native host registration launches a known bundled executable with structured arguments, not shell text. Files are not automatically opened or executed. SHA-256 comparison verifies a provided checksum; it does not establish that a download is malware-free.

History includes original URLs, which may contain signed query parameters. The local database is not application-level encrypted. TLS validation is enabled. No telemetry service, cookie export, credential vault, automatic updater or remote plugin execution is implemented in this version. App/native host registration is per user; avoid registering a host binary from a writable shared directory on a multi-user machine.

Unsigned alpha packages and ad-hoc-signed macOS builds are clearly labeled. Production signing and notarization require release-owner credentials managed as repository secrets, never committed to source or supplied through public issue text.
