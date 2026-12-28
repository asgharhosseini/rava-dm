# Contributing

Use a focused branch and a pull request describing the trigger, observed problem and resulting behavior. Keep the Rust engine independent of the GUI and native intake independent of download execution. Never add mock progress or claim unsupported site/platform coverage.

Before a pull request:

```sh
npm ci
npm run build
npm test
npm run cargo -- fmt --all -- --check
npm run cargo -- test -p rava-core --locked
npm run cargo -- build -p rava-native -p rava-cli --locked
npm run test:native
npm run cargo -- clippy --workspace --all-targets --locked -- -D warnings
npm run test:e2e
```

Install Playwright Chromium with `npx playwright install chromium` when no system Chrome is detected. Native Tauri tests/builds need the platform prerequisites. Do not commit `.tools`, `target`, release binaries, download history, user URLs or credentials. Update `docs/feature-matrix.md` when scope changes and distinguish compile checks, mocked UI checks and real native tests.
