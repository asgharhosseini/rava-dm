# Signed application updates

The app checks `https://github.com/asgharhosseini/rava-dm/releases/download/rava-updates/latest.json` eight seconds after startup, every six hours and through **Check for updates**. This dedicated release channel is independent of extension releases. The official Tauri updater compares SemVer, selects the OS/architecture, verifies the embedded public key and requires a version-bound signature. HTTP and invalid TLS are not enabled in production.

The update dialog displays current/new versions and notes as plain text. Downloading can be cancelled. Verified bytes are installed only after the engine suspends scheduling, cancels active transfers and waits for durable checkpoints. Installation cannot be cancelled after the installer starts. Downloads remain paused after restart; resume them in Rava. On download/checkpoint/install errors scheduling is restored and the dialog offers retry. Offline/429/feed errors never launch an installer.

Application data resides outside the installation folder. NSIS removes only explicitly bundled files, then attempts a nonrecursive directory removal; `Extensions/Chrome` is retained. The stable native host path/extension ID stays registered across upgrades. The first upgrade from 0.1.0 uses the installer because that version had no updater.

## Maintainers

The public updater key is in `src-tauri/tauri.conf.json`. The private key is in GitHub Actions secret `TAURI_SIGNING_PRIVATE_KEY`; a local backup is in ignored `.local/keys/rava-updater.key`. Keep a secure backup. Never commit or print its contents. This key is unrelated to OS publisher certificates and the public Chrome identity key.

For local builds set `TAURI_SIGNING_PRIVATE_KEY` to the absolute private-key path, with `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` matching the key. `tauri build` creates signed NSIS and universal app.tar.gz updater artifacts. To release, update npm/Cargo/Tauri versions together, create `vX.Y.Z`, and run the release workflow. The publish job requires both platform installers and signatures before writing the dedicated feed. The feed script rejects a tag/version mismatch.

`cargo test -p rava-desktop` exercises the official verifier with a small signed, non-executable test fixture, corrupted bytes, incorrect version/platform, old versions, malformed JSON, HTTP 429 and offline endpoints. Test-only localhost HTTP is never used in the production updater configuration.
