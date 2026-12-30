import {
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  Grid,
  Text,
} from '@backstage/ui';
import { coreApis, useApi } from '@backstage/frontend-plugin-api';

import { UserNotificationSettingsCard } from '@backstage/plugin-notifications';

export const NotificationSettings = () => {
  const config = useApi(coreApis.config);
  const fetchApi = useApi(coreApis.fetch);
  const discovery = useApi(coreApis.discovery);
  const errorApi = useApi(coreApis.error);

  const isEnabled =
    config.getOptionalBoolean('notificationsTester.enabled') ?? true;

  const handleNotifyClick = async () => {
    const notificationTesterUrl = await discovery.getBaseUrl(
      'notifications-tester',
    );
    const response = await fetchApi.fetch(`${notificationTesterUrl}/test`, {
      method: 'POST',
    });
    if (!response.ok) {
      errorApi.post(
        new Error(`Failed to send notification: ${response.status}`),
      );
    }
  };

  return (
    <Box pt="3" px="3">
      <Grid.Root columns="12" gap="2">
        <Grid.Item colSpan="9">
          <UserNotificationSettingsCard
            originNames={{ 'plugin:scaffolder': 'Scaffolder' }}
          />
        </Grid.Item>
        {isEnabled && (
          <Grid.Item colSpan="3">
            <Card>
              <CardHeader>
                <Text as="h3" variant="title-x-small">
                  Send Test Notification
                </Text>
              </CardHeader>
              <CardBody>
                <Button
                  variant="primary"
                  onPress={() => void handleNotifyClick()}
                >
                  Notify
                </Button>
                <Box pt="2">
                  <Text variant="body-small">
                    Note: this card is not part of the default Notifications
                    Setting and was added to be able to try out the Notification
                    system for this Demo site.
                  </Text>
                </Box>
              </CardBody>
            </Card>
          </Grid.Item>
        )}
      </Grid.Root>
    </Box>
  );
};
