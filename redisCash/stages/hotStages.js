
import redis from "../../config/redis.js";
import stageModel from "../../models/stage.js";
import stageById from "./stageById.js";

const HOT_STAGES_CACHE_SECONDS = 60 * 3;
const HOT_STAGES_CACHE_KEY = "hot_stages";
const HOT_STAGES_LIMIT = 20;

export const hotStages = async (refreshCache = false) => {
  try {
    // ==========================================
    // 1. REDIS CACHE
    // ==========================================

    if (!refreshCache) {
      const cached = await redis.get(HOT_STAGES_CACHE_KEY);

      if (cached) {
        return typeof cached === "string"
          ? JSON.parse(cached)
          : cached;
      }
    }

    // ==========================================
    // 2. CALCULATE HOT STAGES
    // Retrieve only stage IDs and sorting scores
    // ==========================================

    const hotStageIds = await stageModel.aggregate([

      {
        $addFields: {
          contestantsCount: {
            $size: { $ifNull: ["$contestants", []] }
          },
          queueCount: {
            $size: { $ifNull: ["$queue", []] }
          },
          votersCount: {
            $size: { $ifNull: ["$voters", []] }
          },
          eliminationsCount: {
            $size: { $ifNull: ["$eliminations", []] }
          }
        }
      },

      {
        $match: {
          contestantsCount: { $gt: 0 }
        }
      },

      {
        $addFields: {
          occupancyScore: {
            $multiply: [
              {
                $divide: [
                  "$contestantsCount",
                  {
                    $max: [
                      { $ifNull: ["$MAXCONTESTANTS", 22] },
                      1
                    ]
                  }
                ]
              },
              100
            ]
          },

          queueScore: {
            $multiply: ["$queueCount", 4]
          },

          voterScore: {
            $multiply: ["$votersCount", 1.5]
          },

          progressionScore: {
            $multiply: ["$eliminationsCount", 2]
          },

          recencyScore: {
            $switch: {
              branches: [
                {
                  case: {
                    $gte: [
                      "$updatedAt",
                      {
                        $dateSubtract: {
                          startDate: "$$NOW",
                          unit: "day",
                          amount: 1
                        }
                      }
                    ]
                  },
                  then: 25
                },
                {
                  case: {
                    $gte: [
                      "$updatedAt",
                      {
                        $dateSubtract: {
                          startDate: "$$NOW",
                          unit: "day",
                          amount: 3
                        }
                      }
                    ]
                  },
                  then: 15
                },
                {
                  case: {
                    $gte: [
                      "$updatedAt",
                      {
                        $dateSubtract: {
                          startDate: "$$NOW",
                          unit: "day",
                          amount: 7
                        }
                      }
                    ]
                  },
                  then: 5
                }
              ],
              default: 0
            }
          }
        }
      },

      {
        $addFields: {
          hotScore: {
            $add: [
              "$occupancyScore",
              "$queueScore",
              "$voterScore",
              "$progressionScore",
              "$recencyScore"
            ]
          }
        }
      },

      {
        $sort: {
          hotScore: -1,
          votersCount: -1,
          updatedAt: -1,
          _id: 1
        }
      },

      {
        $limit: HOT_STAGES_LIMIT
      },

      // Keep only what is needed to fetch complete stages
      {
        $project: {
          _id: 1
        }
      }

    ]);

    // ==========================================
    // 3. FETCH COMPLETE STAGES THROUGH stageById
    // Reuses individual stage Redis caches
    // ==========================================

    const stages = await Promise.all(
      hotStageIds.map(({ _id }) =>
        stageById(_id.toString(), refreshCache)
      )
    );

    // Remove stages that no longer exist
    const validStages = stages.filter(Boolean);

    // ==========================================
    // 4. SAVE TO REDIS
    // ==========================================

    await redis.set(
      HOT_STAGES_CACHE_KEY,
      JSON.stringify(validStages),
      {
        ex: HOT_STAGES_CACHE_SECONDS
      }
    );

    return validStages;

  } catch (error) {
    console.error("hotStages error:", error);
    throw error;
  }
};

export default hotStages;
