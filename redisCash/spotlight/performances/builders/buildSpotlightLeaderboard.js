import { recalculateSpotlightScore } from "../../../../controllers/arenaController.js";
import arenaPostModel from "../../../../models/arenaPost.js";
import { MAX_SPOTLIGHT, SPOTLIGHT_PAGE_SIZE } from "../spotlightConfig/spotlightConfig.js";



const buildSpotlightLeaderboard = async ({
  performances,
  type,
  region = null,
  country = null,
}) => {

  // 1. Refresh scores
  for (const performance of performances) {
    performance.spotlightScore =
      recalculateSpotlightScore(performance);
  }

  // 2. Sort by refreshed score
  performances.sort(
    (a, b) => b.spotlightScore - a.spotlightScore
  );

  // 3. Keep the top 500
  const leaderboard = performances.slice(0, MAX_SPOTLIGHT);

  const bulkOperations = [];
  const spotlightIds = [];

  // 4. Assign rankings and pages
  leaderboard.forEach((performance, index) => {
    const rank = index + 1;

    const page = Math.ceil(
      rank / SPOTLIGHT_PAGE_SIZE
    );

    spotlightIds.push(performance._id);

    let spotlightData;

    if (type === "global") {
      spotlightData = {
        spotlight: true,
        rank,
        page,
        updatedAt: new Date(),
      };
    } else if (type === "regional") {
      spotlightData = {
        spotlight: true,
        region,
        rank,
        page,
        updatedAt: new Date(),
      };
    } else if (type === "local") {
      spotlightData = {
        spotlight: true,
        country,
        rank,
        page,
        updatedAt: new Date(),
      };
    }

    if (!spotlightData) {
      throw new Error(`Invalid Spotlight type: ${type}`);
    }

    bulkOperations.push({
      updateOne: {
        filter: {
          _id: performance._id,
        },
        update: {
          $set: {
            spotlightScore: performance.spotlightScore,
            [`${type}Spotlight`]: spotlightData,
          },
        },
      },
    });
  });

  // 5. Persist new rankings
  if (bulkOperations.length) {
    await arenaPostModel.bulkWrite(bulkOperations);
  }

  // 6. Remove performances that left this leaderboard
  let removeFilter;
  let removeUpdate;

  if (type === "global") {
    removeFilter = {
      "globalSpotlight.spotlight": true,
    };

    removeUpdate = {
      globalSpotlight: {
        spotlight: false,
        rank: null,
        page: null,
        updatedAt: null,
      },
    };
  } else if (type === "regional") {
    removeFilter = {
      "regionalSpotlight.spotlight": true,
      "regionalSpotlight.region": region,
    };

    removeUpdate = {
      regionalSpotlight: {
        spotlight: false,
        rank: null,
        page: null,
        region: null,
        updatedAt: null,
      },
    };
  } else {
    removeFilter = {
      "localSpotlight.spotlight": true,
      "localSpotlight.country": country,
    };

    removeUpdate = {
      localSpotlight: {
        spotlight: false,
        rank: null,
        page: null,
        country: null,
        updatedAt: null,
      },
    };
  }

  await arenaPostModel.updateMany(
    {
      ...removeFilter,
      _id: {
        $nin: spotlightIds,
      },
    },
    {
      $set: removeUpdate,
    }
  );

  return leaderboard;
};

export default buildSpotlightLeaderboard;