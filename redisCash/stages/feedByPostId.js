
import mongoose from "mongoose";
import redis from "../../config/redis.js";
import StageFeedModel from "../../models/stage/stagePost/stagePostFeed.js";

const FEED_CACHE_SECONDS = 60 * 5;
const DEFAULT_LIMIT = 15;
const MAX_LIMIT = 30;

export const feedByPostId = async (
  postId,
  {
    page = 1,
    limit = DEFAULT_LIMIT,
    refreshCache = false,
  } = {}
) => {
  try {
    // -----------------------------
    // VALIDATE POST ID
    // -----------------------------

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      throw new Error("Invalid post ID");
    }

    const objectId = new mongoose.Types.ObjectId(postId);

    // -----------------------------
    // VALIDATE PAGINATION
    // -----------------------------

    const currentPage = Math.max(
      Number.parseInt(page, 10) || 1,
      1
    );

    const pageLimit = Math.min(
      Math.max(Number.parseInt(limit, 10) || DEFAULT_LIMIT, 1),
      MAX_LIMIT
    );

    const skip = (currentPage - 1) * pageLimit;

    // -----------------------------
    // REDIS CACHE VERSION
    // -----------------------------

    const versionKey = `feed:post:${objectId.toString()}:version`;

    const cacheVersion = (await redis.get(versionKey)) || 0;

    // -----------------------------
    // REDIS CACHE
    // -----------------------------

    const cacheKey = `feed:post:${objectId.toString()}:v:${cacheVersion}:page:${currentPage}:limit:${pageLimit}`;

    if (!refreshCache) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        return typeof cached === "string"
          ? JSON.parse(cached)
          : cached;
      }
    }

    // -----------------------------
    // MONGODB AGGREGATION
    // -----------------------------

    const feeds = await StageFeedModel.aggregate([
      {
        $match: {
          post_id: objectId,
        },
      },

      {
        $sort: {
          createdAt: -1,
          _id: -1,
        },
      },

      {
        $skip: skip,
      },

      {
        $limit: pageLimit + 1,
      },

      // -----------------------------
      // FETCH FEEDER PROFILE
      // -----------------------------

      {
        $lookup: {
          from: "users",
          localField: "feeder_id",
          foreignField: "_id",
          pipeline: [
            {
              $project: {
                _id: 1,
                name: 1,
                username: 1,
                "profileImage.publicUrl": 1,
                city: 1,
                state: 1,
                country: 1,
                talent: 1,
              },
            },
          ],
          as: "feeder",
        },
      },

      {
        $addFields: {
          feeder: {
            $ifNull: [
              {
                $arrayElemAt: ["$feeder", 0],
              },
              null,
            ],
          },
        },
      },
    ]);

    // -----------------------------
    // PAGINATION
    // -----------------------------

    const hasMore = feeds.length > pageLimit;

    const results = hasMore
      ? feeds.slice(0, pageLimit)
      : feeds;

    const result = {
      feeds: results,
      pagination: {
        page: currentPage,
        limit: pageLimit,
        hasMore,
      },
    };

    // -----------------------------
    // SAVE TO REDIS
    // -----------------------------

    await redis.set(
      cacheKey,
      JSON.stringify(result),
      {
        ex: FEED_CACHE_SECONDS,
      }
    );

    return result;

  } catch (error) {
    console.error("feedByPostId error:", error);
    throw error;
  }
};

export default feedByPostId;
