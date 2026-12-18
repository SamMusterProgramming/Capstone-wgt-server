
import redis from "../../config/redis.js";
import stageModel from "../../models/stage.js";
import stageById from "./stageById.js";

const TRENDING_STAGES_CACHE_SECONDS = 60 * 5;
const TRENDING_STAGES_LIMIT = 15;

const trendingStages = async (
  userCountryCode,
  otherCountries,
  refreshCache = false
) => {
  const cacheKey = `trending_stages_${userCountryCode}`;

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  try {
    // ==========================================
    // 1. REDIS CACHE
    // ==========================================

    if (!refreshCache) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        return typeof cached === "string"
          ? JSON.parse(cached)
          : cached;
      }
    }

    // ==========================================
    // 2. BUILD TRENDING PIPELINE
    // Only retrieve stage IDs and trending scores
    // ==========================================

    const buildPipeline = (countries) => [
      {
        $match: {
          region: {
            $in: countries,
          },
          updatedAt: {
            $gte: thirtyDaysAgo,
          },
        },
      },

      {
        $addFields: {
          contestantsCount: {
            $size: { $ifNull: ["$contestants", []] },
          },
          queueCount: {
            $size: { $ifNull: ["$queue", []] },
          },
          votersCount: {
            $size: { $ifNull: ["$voters", []] },
          },
          eliminationsCount: {
            $size: { $ifNull: ["$eliminations", []] },
          },
        },
      },

      {
        $match: {
          contestantsCount: {
            $gt: 0,
          },
        },
      },

      {
        $addFields: {
          hotScore: {
            $add: [
              {
                $multiply: [
                  {
                    $divide: [
                      "$contestantsCount",
                      {
                        $max: [
                          { $ifNull: ["$MAXCONTESTANTS", 22] },
                          1,
                        ],
                      },
                    ],
                  },
                  100,
                ],
              },

              {
                $multiply: ["$queueCount", 4],
              },

              {
                $multiply: ["$votersCount", 2],
              },

              {
                $multiply: ["$eliminationsCount", 3],
              },
            ],
          },
        },
      },

      {
        $sort: {
          hotScore: -1,
          updatedAt: -1,
          _id: 1,
        },
      },

      {
        $limit: TRENDING_STAGES_LIMIT,
      },

      {
        $project: {
          _id: 1,
          hotScore: 1,
        },
      },
    ];

    // ==========================================
    // 3. FETCH LOCAL STAGE IDS
    // ==========================================

    const localStages = userCountryCode
      ? await stageModel.aggregate(
          buildPipeline([userCountryCode])
        )
      : [];

    // ==========================================
    // 4. FETCH REGIONAL STAGE IDS
    // ==========================================

    const normalizedOtherCountries = [
      ...new Set(
        (otherCountries || []).filter(
          (country) =>
            country &&
            country !== userCountryCode
        )
      ),
    ];

    const regionalStages = normalizedOtherCountries.length
      ? await stageModel.aggregate(
          buildPipeline(normalizedOtherCountries)
        )
      : [];

    // ==========================================
    // 5. COMBINE TRENDING IDS
    // ==========================================

    const trendingStageIds = [
      ...localStages,
      ...regionalStages,
    ];

    // ==========================================
    // 6. FETCH COMPLETE STAGES THROUGH stageById
    // Reuses individual stage Redis caches
    // ==========================================

    const stages = await Promise.all(
      trendingStageIds.map(({ _id }) =>
        stageById(_id.toString(), refreshCache)
      )
    );

    // Remove stages that no longer exist
    const validStages = stages.filter(Boolean);

    // ==========================================
    // 7. SAVE TRENDING RESULTS TO REDIS
    // ==========================================

    await redis.set(
      cacheKey,
      JSON.stringify(validStages),
      {
        ex: TRENDING_STAGES_CACHE_SECONDS,
      }
    );

    return validStages;

  } catch (error) {
    console.error("trendingStages error:", error);
    throw error;
  }
};

export default trendingStages;
