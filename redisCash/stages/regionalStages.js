
import redis from "../../config/redis.js";
import stageModel from "../../models/stage.js";
import stageById from "./stageById.js";

const REGION_STAGES_CACHE_SECONDS = 60 * 3;

export const regionalStages = async (
  region,
  refreshCache = false
) => {
  if (!region || typeof region !== "string") {
    throw new Error("A valid region is required.");
  }

  const normalizedRegion = region.trim().toUpperCase();
  const cacheKey = `region_stages:${normalizedRegion}`;

  try {
    // ==========================================
    // 1. REGIONAL REDIS CACHE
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
    // 2. FETCH ONLY STAGE IDS
    // ==========================================

    const stages = await stageModel
      .find({
        region: normalizedRegion,
      })
      .select("_id")
      .sort({
        talentType: 1,
        name: 1,
      })
      .lean();

    if (!stages.length) {
      await redis.set(
        cacheKey,
        JSON.stringify([]),
        {
          ex: REGION_STAGES_CACHE_SECONDS,
        }
      );

      return [];
    }

    // ==========================================
    // 3. RESOLVE STAGES THROUGH stageById
    // ==========================================

    const resolvedStages = await Promise.all(
      stages.map((stage) =>
        stageById(
          stage._id.toString(),
          refreshCache
        )
      )
    );

    const result = resolvedStages.filter(Boolean);

    // ==========================================
    // 4. SAVE COMPLETE REGIONAL COLLECTION
    // ==========================================

    await redis.set(
      cacheKey,
      JSON.stringify(result),
      {
        ex: REGION_STAGES_CACHE_SECONDS,
      }
    );

    return result;

  } catch (error) {
    console.error("regionalStages error:", error);
    throw error;
  }
};

export default regionalStages;
