# Rava interface contract

The product surface is a desktop download workspace. The user's primary action is adding a URL; repeat actions are pause, resume, inspect and locate. Download names and state take precedence over statistics. Reference: the IDM main-dialog workflow reviewed for this task, with an independent visual design.

Direction: quiet utility, warm off-white workspace, forest green actions, compact sidebar, type-specific file icons, a real activity trace. Avoid invented transfers, marketing counters and simulated download success.

Target viewports: 1365x900, 820x720 and browser preview at 390x844. Desktop minimum: 760x580. Persian uses RTL and mixed-direction file paths remain LTR. All actions require keyboard access, visible focus, labels, reduced-motion support and sufficient text contrast.

States: loading shows connection progress; empty offers Add download; error retains available data with retry; partial batch acceptance retains only unsuccessful URLs; success shows actual engine state; permission/preview explains that a native engine is required. Native directory selection has a cancel path. Modal focus is trapped and restored.
