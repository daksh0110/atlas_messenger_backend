import { Socket } from "socket.io";
import { UserLastSequenceModel } from "../models/user_last_sequence";
import { ChatMemberModel } from "../models/chat_group_member.modal";
import { ChatEventModel, CHAT_EVENT } from "../models/chat_events_modal";
import { CHAT_TYPE, ChatGroupModel } from "../models/chat_group.modal";
import { Types } from "mongoose";
import { requestService } from "../services/request_service";
import {
  FRIENDSHIP_STATUS,
  FriendshipModel,
} from "../models/friend_request.model";

export const syncChats = async (socket: Socket, userId: string) => {
  socket.on("chat_sync", async () => {
    try {
      const userSeq = await UserLastSequenceModel.findOne({ user_id: userId });
      const last_sequence = userSeq?.last_sequence || 0;

      const chatMembers = await ChatMemberModel.find({
        user_id: userId,
        is_active: true,
      });
      const chatIds = chatMembers.map((cm) => cm.chat_id);

      const [coMemberIds, friendships] = await Promise.all([
        chatIds.length
          ? ChatMemberModel.find({
              chat_id: { $in: chatIds },
              is_active: true,
              user_id: { $ne: new Types.ObjectId(userId) },
            }).distinct("user_id")
          : Promise.resolve([]),
        FriendshipModel.find({
          $or: [{ requester_id: userId }, { recipient_id: userId }],
          status: {
            $in: [FRIENDSHIP_STATUS.ACCEPTED, FRIENDSHIP_STATUS.PENDING],
          },
        })
          .select("requester_id recipient_id")
          .lean(),
      ]);

      const relatedUserIdStrings = new Set<string>();
      for (const id of coMemberIds) {
        relatedUserIdStrings.add(id.toString());
      }
      for (const f of friendships) {
        const reqId = f.requester_id.toString();
        const recId = f.recipient_id.toString();
        if (reqId !== userId) relatedUserIdStrings.add(reqId);
        if (recId !== userId) relatedUserIdStrings.add(recId);
      }
      const relatedUserObjectIds = Array.from(relatedUserIdStrings).map(
        (id) => new Types.ObjectId(id),
      );

      const orConditions: Record<string, any>[] = [
        { chat_id: { $in: chatIds } },
        { is_global: true, event: { $ne: CHAT_EVENT.USER_DETAIL_EVENT } },
      ];
      if (relatedUserObjectIds.length > 0) {
        orConditions.push({
          event: CHAT_EVENT.USER_DETAIL_EVENT,
          actor_id: { $in: relatedUserObjectIds },
        });
      }

      const missedEvents = await ChatEventModel.find({
        sequence: { $gt: last_sequence },
        $or: orConditions,
        excluded_user_ids: { $ne: new Types.ObjectId(userId) },
      }).sort({ sequence: 1 });

      for (const event of missedEvents) {
        const payloadWithSeq = { ...event.payload, sequence: event.sequence };

        switch (event.event) {
          case CHAT_EVENT.MESSAGE_SENT:
            socket.emit("receive_message", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_DELIVERED:
            socket.emit("message_delivered", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_READ:
            socket.emit("message_read", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_CREATED:
            socket.emit("group-created", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_MEMBER_ADDED:
            socket.emit("group-member-added", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_MEMBER_REMOVED:
            socket.emit("group-member-removed", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_MEMBER_LEFT:
            socket.emit("group-member-left", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_MEMBER_ROLE_UPDATED:
            socket.emit("group-member-role-updated", payloadWithSeq);
            break;
          case CHAT_EVENT.GROUP_PROFILE_UPDATED:
            socket.emit("group-profile-updated", payloadWithSeq);
            break;
          case CHAT_EVENT.USER_DETAIL_EVENT:
            socket.emit("user-info-updated", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_REACTION:
            socket.emit("message_reaction", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_DELETED:
            socket.emit("message_deleted", payloadWithSeq);
            break;
          case CHAT_EVENT.DISAPPEARING_MESSAGES_UPDATED:
            socket.emit("disappearing_messages_updated", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_EDITED:
            socket.emit("message_edited", payloadWithSeq);
            break;
          case CHAT_EVENT.MESSAGE_PINNED:
            socket.emit("message_pinned", payloadWithSeq);
            break;
        }
      }

      const groups = await ChatGroupModel.find({
        _id: {
          $in: chatIds,
        },
        type: CHAT_TYPE.GROUP,
      }).lean();

      for (const group of groups) {
        const participants = await ChatMemberModel.find({
          chat_id: group._id,
          is_active: true,
        })
          .populate<{
            user_id: {
              _id: Types.ObjectId;
              name: string;
              profilePic?: string;
            };
          }>("user_id", "name profilePic")
          .lean();

        const groupData = {
          chat_id: group._id.toString(),
          name: group.name,
          profile_pic_url: group.image,
          description: group.bio,
          type: group.type,
          participants: participants.map((p) => ({
            user_id: p.user_id._id.toString(),
            role: p.role,
            name: p.user_id.name,
            profile_pic_url: p.user_id.profilePic,
            chat_id: p.chat_id,
          })),
        };

        socket.emit("group-sync", groupData);
      }

      const relationships =
        await requestService.getAllRelationshipsService(userId);
      socket.emit("relationship_sync", relationships);
    } catch (error) {
      console.error("Failed to sync chats:", error);
      socket.emit("chat_sync_error", {
        message: "Failed to sync chats",
      });
    }
  });

  socket.on("chat_event_ack", async (data) => {
    try {
      const { sequence } = data;
      if (typeof sequence === "number") {
        await UserLastSequenceModel.findOneAndUpdate(
          { user_id: userId },
          { $max: { last_sequence: sequence } },
          { upsert: true },
        );
      }
    } catch (error) {
      console.error("chat_event_ack error:", error);
    }
  });
};
