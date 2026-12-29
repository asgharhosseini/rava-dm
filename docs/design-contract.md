# Rava interface contract

The product surface is a desktop download workspace. The user's primary action is adding a URL; repeat actions are pause, resume, inspect and locate. Download names and state take precedence over statistics. Reference: the IDM main-dialog workflow reviewed for this task, with an independent visual design.

Direction: quiet utility, warm off-white workspace, forest green actions, compact sidebar, type-specific file icons, a real activity trace. Avoid invented transfers, marketing counters and simulated download success.

Target viewports: 1365x900, 820x720 and browser preview at 390x844. Desktop minimum: 760x580. Persian uses RTL and mixed-direction file paths remain LTR. All actions require keyboard access, visible focus, labels, reduced-motion support and sufficient text contrast.

States: loading shows connection progress; empty offers Add download; error retains available data with retry; partial batch acceptance retains only unsuccessful URLs; success shows actual engine state; permission/preview explains that a native engine is required. Native directory selection has a cancel path. Modal focus is trapped and restored.

0.2.0: scrollbars use the existing muted palette, rounded thumbs and transparent tracks with stable gutters. Verify light/dark/system in RTL and LTR. Updater dialog exposes versions, plain-text notes, Later, progress and cancellation before install; engine checkpoints must finish before launching the installer. Video overlays use an isolated shadow root, stay at the upper right, and report unsupported streams without invented download success.

0.3.0: the review dialog is the last step before any app/browser/video transfer. Filename and source/size lead, followed by destination/remember-folder, queue and action. Advanced limits are collapsed; final path/free space remain readable. Preserve the existing quiet utility palette and modal keyboard behavior at 1365x900 and 820x720 in English/light and Persian/dark/RTL. Loading metadata shows a spinner; unavailable HEAD leaves size unknown with a retry; occupied/unwritable paths block confirmation. Browser review shows its real lease countdown and cancellation resumes Chrome. Recovery of an incomplete browser handoff requires an explicit warning/choice, never an automatic duplicate transfer.
