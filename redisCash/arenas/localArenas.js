
import arenaModel from "../../models/arena.js";
import redis from "../../config/redis.js";
import arenaById from "./arenaById.js";
import mongoose from "mongoose";

const LOCAL_ARENAS_CACHE_SECONDS = 60 * 5;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;

// ============================================================
// CURSOR HELPERS
// ============================================================

const encodeCursor = (arena, countryCode, talentType) => {
  const cursor = {
    score: arena.score,
    postCount: arena.postCount,
    starCount: arena.starCount,
    createdAt: arena.createdAt,
    _id: arena._id.toString(),

    // Bind cursor to its current result set
    countryCode,
    talentType: talentType || null,
  };

  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
};

const decodeCursor = (token, countryCode, talentType) => {
  if (!token) return null;

  try {
    const cursor = JSON.parse(
      Buffer.from(token, "base64url").toString("utf8")
    );

    if (
      !Number.isFinite(cursor.score) ||
      !Number.isFinite(cursor.postCount) ||
      !Number.isFinite(cursor.starCount) ||
      !cursor.createdAt ||
      !mongoose.Types.ObjectId.isValid(cursor._id)
    ) {
      throw new Error("Invalid cursor");
    }

    // Reject cursors belonging to another region
    if (
      cursor.countryCode &&
      cursor.countryCode !== countryCode
    ) {
      throw new Error("Cursor region mismatch");
    }

    // Reject cursors belonging to another talent filter
    if (
      (cursor.talentType || null) !== (talentType || null)
    ) {
      throw new Error("Cursor talent mismatch");
    }

    const createdAt = new Date(cursor.createdAt);

    if (Number.isNaN(createdAt.getTime())) {
      throw new Error("Invalid cursor date");
    }

    return {
      score: cursor.score,
      postCount: cursor.postCount,
      starCount: cursor.starCount,
      createdAt,
      _id: new mongoose.Types.ObjectId(cursor._id),
    };

  } catch {
    const error = new Error("Invalid pagination cursor");
    error.code = "INVALID_CURSOR";
    throw error;
  }
};

// ============================================================
// LOCAL ARENAS
// ============================================================

const localArenas = async (
  countryCode = "US",
  cursorToken = null,
  limit = DEFAULT_LIMIT,
  refreshCache = false,
  talentType = null
) => {
  try {
    // --------------------------------------------------------
    // NORMALIZE INPUTS
    // --------------------------------------------------------

    const normalizedCountryCode = String(countryCode || "US")
      .trim()
      .toUpperCase();

    const normalizedTalentType =
      typeof talentType === "string" && talentType.trim()
        ? talentType.trim()
        : null;

    const safeLimit = Math.min(
      Math.max(Number(limit) || DEFAULT_LIMIT, 1),
      MAX_LIMIT
    );

    const cursor = decodeCursor(
      cursorToken,
      normalizedCountryCode,
      normalizedTalentType
    );

    // --------------------------------------------------------
    // REDIS
    // --------------------------------------------------------

    const cacheKey = [
      "local_arenas",
      normalizedCountryCode,
      normalizedTalentType
        ? encodeURIComponent(normalizedTalentType)
        : "all",
      safeLimit,
      cursorToken || "first",
    ].join(":");

    if (!refreshCache) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        return typeof cached === "string"
          ? JSON.parse(cached)
          : cached;
      }
    }

    // --------------------------------------------------------
    // MONGODB QUERY
    // --------------------------------------------------------

    const match = {
      region: normalizedCountryCode,
      postCount: { $gt: 0 },

      // Optional talent filter
      ...(normalizedTalentType && {
        talentType: normalizedTalentType,
      }),
    };

    const pipeline = [
      {
        $match: match,
      },

      // ------------------------------------------------------
      // CALCULATE RANKING SCORE
      // ------------------------------------------------------

      {
        $addFields: {
          score: {
            $add: [
              {
                $multiply: [
                  { $ifNull: ["$postCount", 0] },
                  10,
                ],
              },
              {
                $multiply: [
                  { $ifNull: ["$starCount", 0] },
                  2,
                ],
              },
              {
                $multiply: [
                  { $ifNull: ["$viewCount", 0] },
                  0.01,
                ],
              },
            ],
          },
        },
      },
    ];

    // --------------------------------------------------------
    // CURSOR FILTER
    // --------------------------------------------------------

    if (cursor) {
      pipeline.push({
        $match: {
          $or: [
            {
              score: { $lt: cursor.score },
            },
            {
              score: cursor.score,
              postCount: { $lt: cursor.postCount },
            },
            {
              score: cursor.score,
              postCount: cursor.postCount,
              starCount: { $lt: cursor.starCount },
            },
            {
              score: cursor.score,
              postCount: cursor.postCount,
              starCount: cursor.starCount,
              createdAt: { $lt: cursor.createdAt },
            },
            {
              score: cursor.score,
              postCount: cursor.postCount,
              starCount: cursor.starCount,
              createdAt: cursor.createdAt,
              _id: { $lt: cursor._id },
            },
          ],
        },
      });
    }

    // --------------------------------------------------------
    // SORT + FETCH IDS
    // --------------------------------------------------------

    pipeline.push(
      {
        $sort: {
          score: -1,
          postCount: -1,
          starCount: -1,
          createdAt: -1,
          _id: -1,
        },
      },
      {
        $limit: safeLimit + 1,
      },
      {
        $project: {
          _id: 1,
          score: 1,
          postCount: 1,
          starCount: 1,
          createdAt: 1,
        },
      }
    );

    const rankedArenas = await arenaModel.aggregate(pipeline);

    // --------------------------------------------------------
    // CHECK NEXT PAGE
    // --------------------------------------------------------

    const hasMore = rankedArenas.length > safeLimit;

    const pageArenas = rankedArenas.slice(0, safeLimit);

    const nextCursor =
      hasMore && pageArenas.length
        ? encodeCursor(
            pageArenas[pageArenas.length - 1],
            normalizedCountryCode,
            normalizedTalentType
          )
        : null;

    // --------------------------------------------------------
    // RESOLVE FULL ARENAS THROUGH arenaById
    // --------------------------------------------------------

    const arenas = await Promise.all(
      pageArenas.map(async (item) => {
        const arena = await arenaById(
          item._id.toString(),
          false
        );

        if (!arena) return null;

        return {
          ...arena,
          score: item.score,
        };
      })
    );

    const result = {
      arenas: arenas.filter(Boolean),
      hasMore,
      nextCursor,
    };

    // --------------------------------------------------------
    // REDIS CACHE
    // --------------------------------------------------------

    await redis.set(
      cacheKey,
      JSON.stringify(result),
      {
        ex: LOCAL_ARENAS_CACHE_SECONDS,
      }
    );

    return result;

  } catch (error) {
    console.error("localArenas error:", error);
    throw error;
  }
};

export default localArenas;
