import admin from "../config/firebase";
import { UserModel } from "../models/user.model";
import {
  SendNotificationInput,
  serializeNotificationData,
  validateNotificationInput,
} from "../types/notification.types";

const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

export const sendNotification = async (input: SendNotificationInput) => {
  validateNotificationInput(input);

  const tag = input.tag ?? input.data.notification_tag;
  const serializedData = serializeNotificationData(input.data);

  try {
    const response = await admin.messaging().send({
      token: input.token,
      notification: {
        title: input.title,
        body: input.body,
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
      },
      data: serializedData,
      android: {
        priority: input.priority ?? "high",
        ...(input.ttlMs ? { ttl: input.ttlMs } : {}),
        ...(input.collapseKey ? { collapseKey: input.collapseKey } : {}),
        notification: {
          channelId: input.channelId,
          tag,
          sound: "default",
          clickAction: "FLUTTER_NOTIFICATION_CLICK",
        },
      },
      apns: {
        payload: {
          aps: {
            sound: "default",
            threadId: tag,
          },
        },
      },
    });

    return response;
  } catch (error: any) {
    if (INVALID_TOKEN_CODES.has(error?.code)) {
      await UserModel.updateMany(
        { fcm_token: input.token },
        { $set: { fcm_token: null } },
      ).catch(() => {});
    }
    console.error("Failed to send notification:", error);
    throw error;
  }
};
