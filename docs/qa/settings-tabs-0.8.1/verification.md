# Rava 0.8.1 settings verification

The frontend production build, 7 frontend unit tests and 27 extension tests passed. The complete UI suite covered the existing 31 workflows and 6 new settings workflows; after correcting test selectors, the 6 affected settings cases passed, with a delayed-loading case added and checked separately. Final CI results are recorded below when complete.

New checks cover one retained preferences draft across five tabs, queue/browser drafts and independent submission, no nested forms, unrelated invalid fields not blocking queue/registration actions, Save opening the invalid tab and focusing its field, retry after a failed save, setup-dialog return, reset, LTR/RTL keyboard tabs, loading/empty/offline/permission states and persistent narrow-window actions. Screenshots use only synthetic data with a mocked native bridge, not the user's installed profile. [Design evidence](evidence.json).

This change organizes existing controls; power behavior and extension 0.5.0 remain unchanged. No Sleep/shutdown is executed by UI tests. Native Windows artifact verification, both-platform installer publication and installed-version checks are appended only after completion. Manual macOS installation/UI testing remains outstanding.
