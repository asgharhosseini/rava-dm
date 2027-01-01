# Rava 0.8.1 — compact tabbed main preferences

Main preferences are now organized into Download, Queues, Browser, After completion and Appearance tabs instead of one long page.

- Compact grouped controls, a scrollable content area and persistent Save/Reset actions.
- Unsaved application preferences, queue forms and browser registration drafts survive tab changes.
- Real queue management and browser setup/registration are available inside their tabs. Their independent forms do not submit or validate unrelated application preferences.
- Save checks every preference panel, opens the tab containing an invalid field and focuses it. Failed saves keep input; reset remains confirmed.
- Accessible tab/tabpanel semantics, keyboard Home/End and LTR/RTL arrow navigation, Persian/English and light/dark layouts.
- Existing download engine, queue plans, completion countdowns and Rava Connect 0.5.0 behavior are preserved. No new browser permission or extension reload is needed for this interface update.

[Guide](https://github.com/asgharhosseini/rava-dm/blob/main/docs/settings-tabs.md) · [Verification](https://github.com/asgharhosseini/rava-dm/blob/main/docs/qa/settings-tabs-0.8.1/verification.md)

Windows: Rava_0.8.1_x64-setup.exe. macOS Intel/Apple Silicon: Rava_0.8.1_universal.dmg. Chrome package: Rava-Connect-Chrome-0.5.0.zip. OS publisher certificates/notarization, manual macOS installation/UI and physical power-action testing are not claimed. The existing YouTube 403 limitation remains unresolved.

[Source](https://github.com/asgharhosseini/rava-dm) · [Support](https://donofa.ir/asgharhosseiniv)
