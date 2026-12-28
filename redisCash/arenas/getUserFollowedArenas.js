import mongoose from "mongoose";

import arenaFollowerModel from "../../models/arena/arenaFollower.js";
import redis from "../../config/redis.js";

const FOLLOWED_ARENAS_CACHE_SECONDS = 60 * 5;

const userFollowedArenas = async (
  userId,
  refreshCache = false
) => {
  const cacheKey = `user:${userId}:followedArenas`;

  try {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      throw new Error("Invalid user ID");
    }

    if (!refreshCache) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        return typeof cached === "string"
          ? JSON.parse(cached)
          : cached;
      }
    }

    const result = await arenaFollowerModel.aggregate([
      {
        $match: {
          user_id: new mongoose.Types.ObjectId(userId),
        },
      },
      {
        $group: {
          _id: null,
          arenas: {
            $addToSet: "$arena_id",
          },
        },
      },
      {
        $project: {
          _id: 0,
          arenas: 1,
        },
      },
    ]);

    const arenaIds = result[0]?.arenas || [];

    await redis.set(
      cacheKey,
      JSON.stringify(arenaIds),
      {
        ex: FOLLOWED_ARENAS_CACHE_SECONDS,
      }
    );

    return arenaIds;
  } catch (error) {
    console.error("userFollowedArenas error:", error);
    throw error;
  }
};

export default userFollowedArenas;