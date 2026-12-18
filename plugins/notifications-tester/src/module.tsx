import {
  createFrontendModule,
  SubPageBlueprint,
} from '@backstage/frontend-plugin-api';

// Adds a Notifications sub-page to the user settings page, with the
// notification settings card and a button to send a test notification
const notificationsSubPage = SubPageBlueprint.make({
  name: 'notifications',
  params: {
    path: 'notifications',
    title: 'Notifications',
    loader: async () => {
      const { NotificationSettings } =
        await import('./components/NotificationSettings');
      return <NotificationSettings />;
    },
  },
});

export const userSettingsModuleNotificationsTester = createFrontendModule({
  pluginId: 'user-settings',
  extensions: [notificationsSubPage],
});
