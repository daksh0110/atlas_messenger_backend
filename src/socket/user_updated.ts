import { Socket } from "socket.io";
import { createChatEvent } from "../services/event.service";
import { CHAT_EVENT } from "../models/chat_events_modal";
import { ChatMemberModel } from "../models/chat_group_member.modal";
import {
  FRIENDSHIP_STATUS,
  FriendshipModel,
} from "../models/friend_request.model";
import { io } from "./socket.connection";

export const userUpdatedSocket = (socket: Socket) => {
  socket.on("user-info-updated", async (data) => {
    try {
      const actorId = (socket.data.userId || data?.user_id)?.toString();
      if (!actorId) return;

      const eventPayload = await createChatEvent({
        actor_id: actorId,
        event: CHAT_EVENT.USER_DETAIL_EVENT,
        payload: { ...data, user_id: actorId },
        is_global: false,
      });

      const myChatIds = await ChatMemberModel.find({
        user_id: actorId,
        is_active: true,
      }).distinct("chat_id");

      const [coMemberIds, friendships] = await Promise.all([
        myChatIds.length
          ? ChatMemberModel.find({
              chat_id: { $in: myChatIds },
              is_active: true,
            }).distinct("user_id")
          : Promise.resolve([]),
        FriendshipModel.find({
          $or: [{ requester_id: actorId }, { recipient_id: actorId }],
          status: {
            $in: [FRIENDSHIP_STATUS.ACCEPTED, FRIENDSHIP_STATUS.PENDING],
          },
        })
          .select("requester_id recipient_id")
          .lean(),
      ]);

      const targetUserIds = new Set<string>();
      for (const id of coMemberIds) {
        const str = id.toString();
        if (str !== actorId) targetUserIds.add(str);
      }
      for (const f of friendships) {
        const reqId = f.requester_id.toString();
        const recId = f.recipient_id.toString();
        if (reqId !== actorId) targetUserIds.add(reqId);
        if (recId !== actorId) targetUserIds.add(recId);
      }

      const payload = {
        user_id: actorId,
        sequence: eventPayload.sequence,
      };

      for (const targetUserId of targetUserIds) {
        io.to(targetUserId).emit("user-info-updated", payload);
      }
    } catch (error) {
      console.error("user update event failed ", error);
    }
  });
};
