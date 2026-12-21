import arenaModel from "../models/arena.js";
import stageModel from "../models/stage.js";
import talentModel from "../models/talent.js";
import userModel from "../models/users.js";
import arenaById from "../redisCash/arenas/arenaById.js";
import stageById from "../redisCash/stages/stageById.js";
import userProfile from "../redisCash/users/userProfile.js";

const escapeRegex = (string) => {
    return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  };

const searchPeople = async ({
    query,
    skip,
    limit,
  }) => {
  
    const regex = new RegExp(
      escapeRegex(query),
      "i"
    );
  
    const filter = {
      $or: [
        { name: regex },
        { username: regex },
        { talent: regex },
        { city: regex },
      ],
    };
  
    const [results, total] =
      await Promise.all([
  
    userModel.find(filter)
          .select("_id")
          .sort({
            name: 1,
          })
          .skip(skip)
          .limit(limit)
          .lean(),
  
    userModel.countDocuments(filter),
  
      ]);
    const users = await Promise.all(
        results.map((u) => userProfile(u._id, false))
      );

    return {
      results: users.map(user => ({
        ...user,
        resultType: "user",
      })),
  
      total,
  
      hasMore:
        skip + results.length < total,
    };
  };

const searchArenas = async ({
query,
skip,
limit,
}) => {

const regex = new RegExp(
    escapeRegex(query),
    "i"
);

const filter = {
    $or: [
    { arenaName: regex },
    { talentType: regex },
    { region: regex },
    ],
};

const [arenas, total] =
    await Promise.all([
     arenaModel.find(filter)
        .sort("_id")
        .skip(skip)
        .limit(limit)
        .lean(),

    arenaModel.countDocuments(filter),

    ]);
 const newArenas = await Promise.all(
        arenas.map((a) => arenaById(a._id, false))
      );
const results = newArenas.map(arena => ({
    ...arena,
    resultType: "arena",
}));

return {
    results,
    total,
    hasMore:
    skip + results.length < total,
};
};


const searchStages = async ({
  query,
  skip,
  limit,
}) => {

  const regex = new RegExp(
    escapeRegex(query),
    "i"
  );

  const filter = {
    $or: [
      { name: regex },
      { desc: regex },
      { region: regex },
    ],
  };

  const [stages, total] =
    await Promise.all([

      stageModel.find(filter)
        .select("_id")
        .sort("_id")
        .skip(skip)
        .limit(limit)
        .lean(),

      stageModel.countDocuments(filter),

    ]);

  const newStages = await Promise.all(
    stages.map((stage) => stageById(stage._id, false))
  );

  const results = newStages.map((stage) => ({
    ...stage,
    resultType: "stage",
  }));

  return {
    results,
    total,
    hasMore:
      skip + results.length < total,
  };
};

export const searchSuggestions = async (req, res) => {
  try {
    const { q, limit = 5 } = req.query;

    if (!q || q.trim().length < 2) {
      return res.json({
        users: [],
        arenas: [],
        stages: [],
      });
    }

    const search = q.trim();
    const regex = new RegExp(search, "i");
    const searchLimit = Number(limit);

    // ---------------------------------
    // STEP 1: SEARCH FOR MATCHING IDS
    // ---------------------------------

    const [userIds, arenaIds, stageIds] = await Promise.all([
      userModel
        .find({
          $or: [
            { username: regex },
            { name: regex },
          ],
        })
        .select("_id")
        .limit(searchLimit)
        .lean(),

      arenaModel
        .find({
          $or: [
            { arenaName: regex },
            { talentType: regex },
          ],
        })
        .select("_id")
        .limit(searchLimit)
        .lean(),

      stageModel
        .find({
          $or: [
            { name: regex },
            { talentType: regex },
          ],
        })
        .select("_id")
        .limit(searchLimit)
        .lean(),
    ]);

    // ---------------------------------
    // STEP 2: AGGREGATE EACH CATEGORY
    // ---------------------------------

    const [users, arenas, stages] = await Promise.all([
      Promise.all(
        userIds.map(({ _id }) => userProfile(_id, false))
      ),

      Promise.all(
        arenaIds.map(({ _id }) => arenaById(_id, false))
      ),

      Promise.all(
        stageIds.map(({ _id }) => stageById(_id, false))
      ),
    ]);

    // ---------------------------------
    // RESPONSE
    // ---------------------------------

    return res.json({
      users,
      arenas,
      stages,
    });

  } catch (error) {
    console.error("Search suggestions error:", error);

    return res.status(500).json({
      message: "Failed to retrieve search suggestions",
    });
  }
};


  export const deepSearch = async (req, res) => {
    try {
      const {
        q = "",
        type = "people",
        page = 1,
        limit = 20,
      } = req.query;
      const query = q.trim();
      if (!query || query.length < 2) {
        return res.status(200).json({
          results: [],
          page: 1,
          hasMore: false,
          total: 0,
        });
      }
      const allowedTypes = [
        "people",
        "arenas",
        "stages",
      ];
      if (!allowedTypes.includes(type)) {
        return res.status(400).json({
          message: "Invalid search type",
        });
      }
      const pageNumber = Math.max(
        parseInt(page, 10) || 1,
        1
      );
      const limitNumber = Math.min(
        Math.max(parseInt(limit, 10) || 20, 1),
        50
      );
      const skip =
        (pageNumber - 1) * limitNumber;
  
      let result;
  
      switch (type) {
  
        case "people":
          result = await searchPeople({
            query,
            skip,
            limit: limitNumber,
          });
          break;
  
        case "arenas":
          result = await searchArenas({
            query,
            skip,
            limit: limitNumber,
          });
          break;
  
        case "stages":
          result = await searchStages({
            query,
            skip,
            limit: limitNumber,
          });
          break;
      }
  
      return res.status(200).json({
        results: result.results,
        page: pageNumber,
        limit: limitNumber,
        hasMore: result.hasMore,
        total: result.total,
      });
  
    } catch (error) {
  
      console.error(
        "Search error:",
        error
      );
  
      return res.status(500).json({
        message: "Search failed",
      });
    }
  };