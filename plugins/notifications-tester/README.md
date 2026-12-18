# notifications-tester

A frontend module for the `user-settings` plugin that adds a **Notifications** sub-page to the user settings page. The sub-page shows the standard notification settings card and, for this Demo site, a card with a button that sends a test notification through the [`notifications-tester-backend`](../notifications-tester-backend) plugin.

The test card is shown unless `notificationsTester.enabled` is set to `false` in the app config.

## Installation

Add the package to your app:

```bash
# From your root directory
yarn --cwd packages/app add @internal/plugin-notifications-tester
```

The app uses `app.packages: all`, so the module is discovered and installed automatically once it's an app dependency.
