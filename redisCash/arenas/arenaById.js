

import mongoose from "mongoose";
import redis from "../../config/redis.js";
import arenaModel from "../../models/arena.js";

const ARENA_BY_ID_CACHE_SECONDS = 60 * 5;

const arenaById = async (arenaId, refreshCache = false) => {
    try {
        const cacheKey = `arena:${arenaId}`;

        if (!refreshCache) {
            const cached = await redis.get(cacheKey);

            if (cached) {
                return typeof cached === "string"
                    ? JSON.parse(cached)
                    : cached;
            }
        }

        const arenas = await arenaModel.aggregate([
            {
                $match: {
                    _id: new mongoose.Types.ObjectId(arenaId)
                }
            },
            {
                $lookup: {
                    from: "users",
                    localField: "owner_id",
                    foreignField: "_id",
                    as: "owner"
                }
            },
            {
                $unwind: "$owner"
            },
            {
                $lookup: {
                    from: "arenaposts",
                    let: {
                        arenaId: "$_id"
                    },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $eq: [
                                        "$arena_id",
                                        "$$arenaId"
                                    ]
                                }
                            }
                        },
                        {
                            $sort: {
                                createdAt: -1
                            }
                        }
                    ],
                    as: "posts"
                }
            },
            {
                $project: {
                    _id: 1,
                    owner_id: 1,
                    arenaName: 1,
                    talentType: 1,
                    region: 1,
                    biography: 1,
                    description: 1,
                    coverImage: 1,
                    profileImage: 1,
                    followerCount: 1,
                    starCount: 1,
                    postCount: 1,
                    viewCount: 1,
                    verified: 1,
                    createdAt: 1,
                    owner: {
                        _id: "$owner._id",
                        username: "$owner.username",
                        fullname: "$owner.name",
                        profileImage: "$owner.profileImage",
                        verified: "$owner.verified"
                    },
                    posts: 1
                }
            }
        ]);

        const result = arenas[0] || null;

        if (result) {
            await redis.set(
                cacheKey,
                JSON.stringify(result),
                {
                    ex: ARENA_BY_ID_CACHE_SECONDS
                }
            );
        }

        return result;
    } catch (error) {
        console.error("arenaById error:", error);
        throw error;
    }
};

export default arenaById;