export const NOTIFICATION_CHANNEL = {
  CHAT_MESSAGES: "chat_messages",
  FRIEND_REQUESTS: "friend_requests",
} as const;

export type NotificationChannelId =
  (typeof NOTIFICATION_CHANNEL)[keyof typeof NOTIFICATION_CHANNEL];

export type FriendNotificationEvent =
  | "FRIEND_REQUEST_RECEIVED"
  | "FRIEND_REQUEST_ACCEPTED";

export interface FriendRequestNotificationData {
  channel_id: typeof NOTIFICATION_CHANNEL.FRIEND_REQUESTS;
  event: FriendNotificationEvent;
  actor_id: string;
  actor_name: string;
  actor_avatar?: string;
  target_route: "/notifications" | "/user-profile";
  notification_tag: string;
  created_at: string;
}

export type ChatNotificationEvent =
  | "MESSAGE_RECEIVED"
  | "GROUP_CREATED"
  | "GROUP_MEMBER_ADDED"
  | "GROUP_MEMBER_REMOVED"
  | "GROUP_MEMBER_ROLE_UPDATED";

export interface ChatMessageNotificationData {
  channel_id: typeof NOTIFICATION_CHANNEL.CHAT_MESSAGES;
  event: ChatNotificationEvent;
  chat_id: string;
  chat_type: "DIRECT" | "GROUP";
  sender_id: string;
  message_id?: string;
  target_route: "/message";
  notification_tag: string;
  created_at: string;
}

interface BaseNotificationOptions {
  token: string;
  title: string;
  body: string;
  imageUrl?: string;
  tag?: string;
  collapseKey?: string;
  ttlMs?: number;
  priority?: "high" | "normal";
}

export type SendNotificationInput =
  | (BaseNotificationOptions & {
      channelId: typeof NOTIFICATION_CHANNEL.FRIEND_REQUESTS;
      data: FriendRequestNotificationData;
    })
  | (BaseNotificationOptions & {
      channelId: typeof NOTIFICATION_CHANNEL.CHAT_MESSAGES;
      data: ChatMessageNotificationData;
    });

export function validateNotificationInput(input: SendNotificationInput): void {
  if (!input.token || !input.token.trim()) {
    throw new Error("Notification token is required");
  }
  if (!input.title || !input.title.trim()) {
    throw new Error("Notification title is required");
  }
  if (!input.body || !input.body.trim()) {
    throw new Error("Notification body is required");
  }
  if (input.data.channel_id !== input.channelId) {
    throw new Error(
      `Channel mismatch: expected "${input.channelId}", got "${input.data.channel_id}"`,
    );
  }

  if (input.channelId === NOTIFICATION_CHANNEL.FRIEND_REQUESTS) {
    if (!input.data.actor_id) {
      throw new Error("friend_requests notification requires data.actor_id");
    }
    if (!input.data.actor_name) {
      throw new Error("friend_requests notification requires data.actor_name");
    }
    if (!input.data.notification_tag) {
      throw new Error(
        "friend_requests notification requires data.notification_tag",
      );
    }
  } else if (input.channelId === NOTIFICATION_CHANNEL.CHAT_MESSAGES) {
    if (!input.data.chat_id) {
      throw new Error("chat_messages notification requires data.chat_id");
    }
    if (!input.data.sender_id) {
      throw new Error("chat_messages notification requires data.sender_id");
    }
    if (!input.data.notification_tag) {
      throw new Error(
        "chat_messages notification requires data.notification_tag",
      );
    }
  }
}

export function serializeNotificationData(
  data: FriendRequestNotificationData | ChatMessageNotificationData,
): Record<string, string> {
  const serialized: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined && value !== null) {
      serialized[key] = String(value);
    }
  }
  return serialized;
}
