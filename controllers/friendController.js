import mongoose, { Mongoose } from "mongoose";
import friendModel from "../models/friends.js";
import notificationModel from "../models/notifications.js";
import userModel from "../models/users.js";
import { emitNotification } from "./notificationController.js";
import friendshipModel from "../models/friendshipSchema.js";
import friendRequestModel from "../models/friendRequest.js";
import userFriends from "../redisCash/users/userFriends.js";
import userFriendRequestsReceived from "../redisCash/users/userFriendRequestsReceived.js";
import userFriendRequestsSent from "../redisCash/users/userFriendRequestsSent.js";






// ============================================================
// HELPERS
// ============================================================

const getSortedUserIds = (senderId, receiverId) => {
  const idA = senderId.toString();
  const idB = receiverId.toString();

  return idA < idB
    ? [senderId, receiverId]
    : [receiverId, senderId];
};



export const friendRequest = async (req, res) => {
  try {
    const { senderId, receiverId } = req.query;

    // --------------------------------------------------------
    // 1. Prevent sending a request to yourself
    // --------------------------------------------------------

    if (senderId === receiverId) {
      return res.status(400).json({
        message: "You cannot send a friend request to yourself",
      });
    }

    // --------------------------------------------------------
    // 2. Make sure both users exist
    // --------------------------------------------------------

    const [sender, receiver] = await Promise.all([
      userModel.findById(senderId),
      userModel.findById(receiverId),
    ]);

    if (!sender) {
      return res.status(404).json({
        message: "Sender not found",
      });
    }

    if (!receiver) {
      return res.status(404).json({
        message: "Receiver not found",
      });
    }

    // --------------------------------------------------------
    // 3. Check if they are already friends
    // --------------------------------------------------------

    const [user1, user2] = getSortedUserIds(
      senderId,
      receiverId
    );

    const existingFriendship = await friendshipModel.findOne({
      user1,
      user2,
    });

    if (existingFriendship) {
      return res.status(400).json({
        message: "Users are already friends",
      });
    }

    // --------------------------------------------------------
    // 4. Check if sender already has a pending request
    // --------------------------------------------------------

    const existingOutgoingRequest =
      await friendRequestModel.findOne({
        sender: senderId,
        receiver: receiverId,
        status: "pending",
      });

    if (existingOutgoingRequest) {
      return res.status(400).json({
        message: "Request already exists",
      });
    }


    const existingIncomingRequest =
      await friendRequestModel.findOne({
        sender: receiverId,
        receiver: senderId,
        status: "pending",
      });

    if (existingIncomingRequest) {
      return res.status(400).json({
        message:
          "This user has already sent you a friend request",
        request_id: existingIncomingRequest._id,
      });
    }

    // --------------------------------------------------------
    // 6. Create request
    // --------------------------------------------------------

    const request = await friendRequestModel.create({
      sender: senderId,
      receiver: receiverId,
      status: "pending",
    });

    // --------------------------------------------------------
    // 7. Notification
    // --------------------------------------------------------

    await emitNotification(
      receiverId,
      senderId,
      "friends",
      "friend_request",
      {
        sender_id: senderId,
        sender_name: sender.name,
        sender_profile_img:
          sender.profileImage?.publicUrl || null,
        sender_cover_img:
          sender.coverImage?.publicUrl || null,
        sender_region: sender.country,
        request_id: request._id,
      }
    );

    const friendRequests = await userFriendRequestsSent(senderId,1,20,true);

    return res.status(200).json(friendRequests);

  } catch (err) {
    console.log("friendRequest error:", err);

    // Unique index protection
    if (err.code === 11000) {
      return res.status(400).json({
        message: "Friend request already exists",
      });
    }

    return res.status(500).json({
      message: "Server error",
    });
  }
};


// ============================================================
// ACCEPT FRIEND REQUEST
// ============================================================
export const acceptRequest = async (req, res) => {
  try {
    const { senderId, receiverId } = req.query;
    const notificationId = null
    // --------------------------------------------------------
    // 1. Validate IDs
    // --------------------------------------------------------

    // if (
    //   !mongoose.Types.ObjectId.isValid(senderId) ||
    //   !mongoose.Types.ObjectId.isValid(receiverId)
    // ) {
    //   return res.status(400).json({
    //     message: "Invalid user ID",
    //   });
    // }


    // --------------------------------------------------------
    // 2. Prevent accepting yourself
    // --------------------------------------------------------

    if (senderId === receiverId) {
      return res.status(400).json({
        message: "Invalid friend request",
      });
    }

    // --------------------------------------------------------
    // 3. Verify request
    // --------------------------------------------------------

    const request = await friendRequestModel.findOne({
      sender: senderId,
      receiver: receiverId,
      status: "pending",
    });

    if (!request) {
      return res.status(400).json({
        message: "Request expired or invalid",
      });
    }

    // --------------------------------------------------------
    // 4. Get normalized friendship IDs
    // --------------------------------------------------------

    const [user1, user2] = getSortedUserIds(
      senderId,
      receiverId
    );

    // --------------------------------------------------------
    // 5. Create friendship
    // --------------------------------------------------------

    await friendshipModel.create({
      user1,
      user2,
    });

    // --------------------------------------------------------
    // 6. Increment both friend counters
    // --------------------------------------------------------

    await userModel.updateMany(
      {
        _id: {
          $in: [
            senderId,
            receiverId,
          ],
        },
      },
      {
        $inc: {
          friendCount: 1,
        },
      }
    );

    // --------------------------------------------------------
    // 7. Delete accepted friend request
    // --------------------------------------------------------

    await friendRequestModel.deleteOne({
      _id: request._id,
    });

    // --------------------------------------------------------
    // 8. Update original notification
    // --------------------------------------------------------

    if (notificationId) {
      await notificationModel.updateOne(
        {
          _id: notificationId,
        },
        {
          $set: {
            type: "friend_request_accepted_byou",
            is_read: true,
          },
        }
      );
    }

    const updatedNotification = await notificationModel.findOneAndUpdate(
      {
        receiver_id:receiverId,
        sender_id:senderId,
        category: "friends",
        type: "friend_request",
      },
      {
        $set: {
          type: "friend_request_accepted_byou",
          is_read: true,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    // --------------------------------------------------------
    // 9. Get receiver information for notification
    // --------------------------------------------------------

    const receiver = await userModel.findById(
      receiverId
    );

    if (receiver) {
      await emitNotification(
        senderId,
        receiverId,
        "friends",
        "friend_request_accepted",
        {
          sender_name: receiver.name,
          sender_profile_img:
            receiver.profileImage?.publicUrl || null,
          sender_cover_img:
            receiver.coverImage?.publicUrl || null,
          sender_region: receiver.country,
        }
      );
    }

    // --------------------------------------------------------
    // 10. Get updated friend requests
    // --------------------------------------------------------

    const friendRequests = await userFriendRequestsReceived(receiverId,1,20,true);
    const friends =  await userFriends(receiverId,1,20,true)
    return res.status(200).json(
     { 
      requests: friendRequests,
      friends : friends
     }
    );

  } catch (err) {
    console.log(
      "acceptRequest error:",
      err
    );

    // Friendship already exists
    if (err.code === 11000) {
      return res.status(400).json({
        message: "Users are already friends",
      });
    }

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// ============================================================
// DENY FRIEND REQUEST
// ============================================================

export const denyRequest = async (req, res) => {
  try {
    const { senderId, receiverId } = req.query;

    // --------------------------------------------------------
    // Find pending request
    // --------------------------------------------------------

    const request = await friendRequestModel.findOne({
      sender: senderId,
      receiver: receiverId,
      status: "pending",
    });

    if (!request) {
      return res.status(400).json({
        message: "Request expired or invalid",
      });
    }


    await friendRequestModel.deleteOne({
      _id: request._id,
    });


    // --------------------------------------------------------
    // Remove notification
    // --------------------------------------------------------

    await notificationModel.deleteMany({
      type: "friend_request",
      sender_id: senderId,
      receiver_id: receiverId,
    });

    const friendRequests = await userFriendRequestsReceived(receiverId,1,20,true);


    return res.status(200).json(friendRequests);

  } catch (err) {
    console.log("denyRequest error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};


// ============================================================
// CANCEL SENT FRIEND REQUEST
// ============================================================

export const cancelRequest = async (req, res) => {
  try {

    const { senderId, receiverId } = req.query;
    console.log(senderId)
    // --------------------------------------------------------
    // Find pending request
    // --------------------------------------------------------

    const request = await friendRequestModel.findOne({
      sender: senderId,
      receiver: receiverId,
      status: "pending",
    });

    if (!request) {
      return res.status(400).json({
        message: "Request expired or invalid",
      });
    }

    // --------------------------------------------------------
    // Mark as cancelled
    // --------------------------------------------------------

    await friendRequestModel.updateOne(
      {
        _id: request._id,
        status: "pending",
      },
      {
        $set: {
          status: "cancelled",
          respondedAt: new Date(),
        },
      }
    );

    // --------------------------------------------------------
    // Remove notification
    // --------------------------------------------------------

    await notificationModel.deleteMany({
      type: "friend_request",
      sender_id: senderId,
      receiver_id: receiverId,
    });

    const friendRequests = await userFriendRequestsSent(senderId,1,20,true);

    return res.status(200).json(friendRequests);

  } catch (err) {
    console.log("cancelRequest error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};


// ============================================================
// UNFRIEND
// ============================================================


export const unfriendRequest = async (req, res) => {
  try {
    const { senderId, receiverId } = req.query;


    if (!senderId || !receiverId || senderId === receiverId) {
      return res.status(400).json({
        message: "Invalid friendship",
      });
    }

    // Normalize IDs
    const [user1, user2] = getSortedUserIds(
      senderId,
      receiverId
    );

    // Verify friendship
    const friendship = await friendshipModel.findOne({
      user1,
      user2,
    });

    if (!friendship) {
      return res.status(400).json({
        message: "Users are not friends",
      });
    }

    // Delete friendship
    await friendshipModel.deleteOne({
      _id: friendship._id,
    });

    // Decrement both users' friend counts
    await userModel.updateMany(
      {
        _id: {
          $in: [senderId, receiverId],
        },
        friendCount: { $gt: 0 },
      },
      {
        $inc: { friendCount: -1 },
      }
    );

    // Return updated friends list
    const friends = await userFriends(receiverId, 1, 20, true);

    return res.status(200).json(friends);
  } catch (err) {
    console.log("unfriendRequest error:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};


export const getFriendList = async (req, res) => {
  const user_id = req.params.id;
  // await migrateFriends()
  const results = await userFriends(user_id,1,20,true);
  return res.json(results).status(200);

};

export const getFriendRequestsReceived = async (req, res) => {
  const user_id = req.params.id;
  const results = await userFriendRequestsReceived(user_id, 1 , 20 , true);
  return res.json(results).status(200);

};



export const getFriendshipStatus = async (req, res) => {
  try {
    const { user_id, profile_id } = req.query;

    // ------------------------------------------------
    // VALIDATE IDS
    // ------------------------------------------------

    if (
      !mongoose.Types.ObjectId.isValid(user_id) ||
      !mongoose.Types.ObjectId.isValid(profile_id)
    ) {
      return res.status(400).json({
        message: "Invalid user_id or profile_id",
      });
    }

    const senderId = new mongoose.Types.ObjectId(user_id);
    const receiverId = new mongoose.Types.ObjectId(profile_id);

    // ------------------------------------------------
    // SELF
    // ------------------------------------------------

    if (senderId.equals(receiverId)) {
      return res.status(200).json({
        status: "self",
      });
    }


    const friendship = await friendshipModel.findOne({
      $or: [
        {
          user1: senderId,
          user2: receiverId,
        },
        {
          user1: receiverId,
          user2: senderId,
        },
      ],
    }).lean();

    if (friendship) {
      return res.status(200).json({
        status: "friends",
      });
    }

    // ------------------------------------------------
    // USER A SENT REQUEST TO USER B
    // ------------------------------------------------

    const requestSent = await friendRequestModel.findOne({
      sender: senderId,
      receiver: receiverId,
      status: "pending",
    }).lean();

    if (requestSent) {
      return res.status(200).json({
        status: "pending",
        request_id: requestSent._id,
      });
    }

    // ------------------------------------------------
    // USER B SENT REQUEST TO USER A
    // ------------------------------------------------

    const requestReceived = await friendRequestModel.findOne({
      sender: receiverId,
      receiver: senderId,
      status: "pending",
    }).lean();

    if (requestReceived) {
      return res.status(200).json({
        status: "accept",
        request_id: requestReceived._id,
      });
    }

    return res.status(200).json({
      status: "add",
    });

  } catch (error) {
    console.error(
      "getFriendshipStatus error:",
      error
    );

    return res.status(500).json({
      message: "Server error",
    });
  }
};

