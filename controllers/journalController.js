import mongoose from "mongoose";
import userFriends from "../redisCash/users/userFriends.js";
import arenaById from "../redisCash/arenas/arenaById.js";
import stageById from "../redisCash/stages/stageById.js";
import journalModel from "../models/journalSchema.js";
import userProfile from "../redisCash/users/userProfile.js";
import favouriteStages from "../redisCash/stages/favouriteStages.js";




// export const getFriendsJournal = async (req, res) => {
//     try {
//       const userId = req.params.id;
  
//       if (!mongoose.Types.ObjectId.isValid(userId)) {
//         return res.status(400).json({ error: "Invalid user ID" });
//       }
  
//       // ----------------------------------------
//       // GET FRIENDS + INCLUDE CURRENT USER
//       // ----------------------------------------
  
//       const friendsResult = await userFriends(userId);
//       const friends = friendsResult?.users || [];
  
//       const authorIds = [
//         userId,
//         ...friends
//           .map((friend) => friend._id?.toString())
//           .filter((id) => mongoose.Types.ObjectId.isValid(id)),
//       ];       
  
//       const uniqueAuthorIds = [
//         ...new Set(authorIds),
//       ].map((id) => new mongoose.Types.ObjectId(id));
  
//       // ----------------------------------------
//       // HELPERS
//       // ----------------------------------------
  
//       const getId = (value) => value?.toString();
  
//       const findById = (items, id) =>
//         items?.find((item) => getId(item._id) === getId(id)) || null;
  
//       const safeResolve = async (resolver, id, refresh = false) => {
//         try {
//           return await resolver(id, refresh);
//         } catch (error) {
//           console.error(`Journal resolution failed (${id}):`, error);
//           return null;
//         }
//       };
  
//       // ----------------------------------------
//       // FETCH AND RESOLVE IN BATCHES
//       // ----------------------------------------
  
//       const PAGE_SIZE = 20;
//       const journals = [];
  
//       let cursor = null;
//       let hasMore = false;
  
//       while (journals.length < PAGE_SIZE + 1) {
//         const query = {
//           authorId: { $in: uniqueAuthorIds },
//           visibility: { $in: ["public", "friends"] },
//           isDeleted: false,
//         };
  
//         // Stable cursor pagination
//         if (cursor) {
//           query.$or = [
//             { createdAt: { $lt: cursor.createdAt } },
//             {
//               createdAt: cursor.createdAt,
//               _id: { $lt: cursor._id },
//             },
//           ];
//         }
  
//         const batch = await journalModel
//           .find(query)
//           .sort({ createdAt: -1, _id: -1 })
//           .limit(PAGE_SIZE)
//           .lean();
  
//         if (!batch.length) break;
  
//         cursor = {
//           createdAt: batch[batch.length - 1].createdAt,
//           _id: batch[batch.length - 1]._id,
//         };
  
//         // ----------------------------------------
//         // COLLECT UNIQUE IDS
//         // ----------------------------------------
  
//         const authorIds = [
//           ...new Set(batch.map((item) => getId(item.authorId))),
//         ];
  
//         const arenaIds = [
//           ...new Set(
//             batch
//               .filter((item) => item.category === "arena" && item.target)
//               .map((item) => getId(item.target))
//           ),
//         ];
  
//         const stageIds = [
//           ...new Set(
//             batch
//               .filter((item) => item.category === "stage" && item.target)
//               .map((item) => getId(item.target))
//           ),
//         ];
  
//         // ----------------------------------------
//         // RESOLVE AUTHORS
//         // ----------------------------------------
  
//         const authorResults = await Promise.all(
//           authorIds.map(async (id) => [
//             id,
//             await safeResolve(userProfile, id),
//           ])
//         );
  
//         const authorMap = new Map(authorResults);
  
//         // ----------------------------------------
//         // RESOLVE ARENAS
//         // Refresh if a referenced post is missing
//         // ----------------------------------------
  
//         const arenaResults = await Promise.all(
//           arenaIds.map(async (id) => {
//             let arena = await safeResolve(arenaById, id);
  
//             if (arena) {
//               const referencedPosts = batch.filter(
//                 (item) =>
//                   item.category === "arena" &&
//                   getId(item.target) === id &&
//                   item.postId
//               );
  
//               const missingPost = referencedPosts.some(
//                 (item) => !findById(arena.posts, item.postId)
//               );
  
//               if (missingPost) {
//                 arena =
//                   (await safeResolve(arenaById, id, true)) || arena;
//               }
//             }
  
//             return [id, arena];
//           })
//         );
  
//         const arenaMap = new Map(arenaResults);
  
//         // ----------------------------------------
//         // RESOLVE STAGES
//         // Refresh if a referenced contestant is missing
//         // ----------------------------------------
  
//         const stageResults = await Promise.all(
//           stageIds.map(async (id) => {
//             let stage = await safeResolve(stageById, id);
  
//             if (stage) {
//               const referencedContestants = batch.filter(
//                 (item) =>
//                   item.category === "stage" &&
//                   getId(item.target) === id &&
//                   item.postId
//               );
  
//               const missingContestant = referencedContestants.some(
//                 (item) => !findById(stage.contestants, item.postId)
//               );
  
//               if (missingContestant) {
//                 stage =
//                   (await safeResolve(stageById, id, true)) || stage;
//               }
//             }
  
//             return [id, stage];
//           })
//         );
  
//         const stageMap = new Map(stageResults);
  
//         // ----------------------------------------
//         // BUILD FRONTEND-READY JOURNAL ENTRIES
//         // ----------------------------------------
  
//         for (const journal of batch) {
//           const author = authorMap.get(getId(journal.authorId));
  
//           // Author must still exist
//           if (!author) continue;
  
//           const entry = {
//             ...journal,
//             author,
//           };
  
//           // --------------------------------------
//           // ARENA JOURNAL
//           // --------------------------------------
  
//           if (journal.category === "arena") {
//             const arena = arenaMap.get(getId(journal.target));
//             if (!arena) continue;
//             entry.arena = arena;
//             if (journal.postId) {

//               const post = findById(arena.posts, journal.postId);

//               if (!post) continue;
  
//               entry.post = {...post, arena:arena};
//             } else if (journal.type === "performance_added") {
//               continue;
//             }
//           }
  
//           // --------------------------------------
//           // STAGE JOURNAL
//           // --------------------------------------
  
//           else if (journal.category === "stage") {
//             const stage = stageMap.get(getId(journal.target));
  
//             if (!stage || !journal.postId) continue;
  
//             const contestant = findById(
//               stage.contestants,
//               journal.postId
//             );
  
//             if (!contestant) continue;
  
//             entry.stage = stage;
//             entry.contestant = contestant;
//           }
  
//           journals.push(entry);
  
//           if (journals.length === PAGE_SIZE + 1) {
//             hasMore = true;
//             break;
//           }
//         }
//       }
  
//       // ----------------------------------------
//       // RETURN 20 NEWEST VALID ENTRIES
//       // ----------------------------------------
  
//       return res.status(200).json({
//         journals: journals.slice(0, PAGE_SIZE),
//         hasMore,
//       });
  
//     } catch (error) {
//       console.error("getFriendsJournal error:", error);
  
//       return res.status(500).json({
//         error: "Failed to retrieve friends journal",
//       });
//     }
//   }; 
   

export const getFriendsJournal = async (req, res) => {
    try {
      const userId = req.params.id;
  
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ error: "Invalid user ID" });
      }
  
      const PAGE_SIZE = 10;
      const BATCH_SIZE = 10;
  
      const currentUserId = new mongoose.Types.ObjectId(userId);
  
      // ----------------------------------------
      // DECODE CURSOR
      // ----------------------------------------
  
      let cursor = null;
  
      if (req.query.cursor) {
        try {
          const decoded = JSON.parse(
            Buffer.from(req.query.cursor, "base64url").toString("utf8")
          );
  
          if (
            !decoded.createdAt ||
            !mongoose.Types.ObjectId.isValid(decoded._id) ||
            Number.isNaN(new Date(decoded.createdAt).getTime())
          ) {
            throw new Error("Invalid cursor");
          }
  
          cursor = {
            createdAt: new Date(decoded.createdAt),
            _id: new mongoose.Types.ObjectId(decoded._id),
          };
        } catch {
          return res.status(400).json({ error: "Invalid pagination cursor" });
        }
      }
  
      // ----------------------------------------
      // GET FRIENDS
      // ----------------------------------------
  
      const friendsResult = await userFriends(userId);
  
      const friendIds = [
        ...new Set(
          (friendsResult?.users || [])
            .map((friend) => friend._id?.toString())
            .filter(
              (id) =>
                id &&
                mongoose.Types.ObjectId.isValid(id) &&
                id !== userId
            )
        ),
      ].map((id) => new mongoose.Types.ObjectId(id));
  
      // ----------------------------------------
      // GET FAVOURITE STAGES
      // ----------------------------------------
  
      let favouriteStageIds = [];
  
      try {
        const favourites = await favouriteStages(userId);
  
        favouriteStageIds = [
          ...new Set(
            (favourites || [])
              .map((stage) => stage._id?.toString())
              .filter((id) => mongoose.Types.ObjectId.isValid(id))
          ),
        ].map((id) => new mongoose.Types.ObjectId(id));
      } catch (error) {
        console.error("Journal favourite stages error:", error);
      }
  
      // ----------------------------------------
      // BUILD FEED QUERY
      // ----------------------------------------
  
      const feedSources = [
        // Current user's own entries
        {
          authorId: currentUserId,
        },
  
        // Friends' entries
        ...(friendIds.length
          ? [
              {
                authorId: { $in: friendIds },
                visibility: { $in: ["public", "friends"] },
              },
            ]
          : []),
  
        // Public activity from favourite stages
        ...(favouriteStageIds.length
          ? [
              {
                category: "stage",
                target: { $in: favouriteStageIds },
                visibility: "public",
              },
            ]
          : []),
      ];
  
      const query = {
        isDeleted: false,
        $or: feedSources,
      };
  
      // ----------------------------------------
      // CURSOR CONDITION
      // ----------------------------------------
  
      if (cursor) {
        query.$and = [
          {
            $or: [
              { createdAt: { $lt: cursor.createdAt } },
              {
                createdAt: cursor.createdAt,
                _id: { $lt: cursor._id },
              },
            ],
          },
        ];
      }
  
      // ----------------------------------------
      // HELPERS
      // ----------------------------------------
  
      const getId = (value) => value?.toString();
  
      const findById = (items, id) =>
        items?.find((item) => getId(item._id) === getId(id)) || null;
  
      const safeResolve = async (resolver, id, refresh = false) => {
        try {
          return await resolver(id, refresh);
        } catch (error) {
          console.error(`Journal resolution failed (${id}):`, error);
          return null;
        }
      };
  
      // ----------------------------------------
      // RESOLVE A RAW BATCH
      // ----------------------------------------
  
      const resolveBatch = async (batch) => {
        const authorIds = [
          ...new Set(batch.map((item) => getId(item.authorId))),
        ];
  
        const arenaIds = [
          ...new Set(
            batch
              .filter((item) => item.category === "arena" && item.target)
              .map((item) => getId(item.target))
          ),
        ];
  
        const stageIds = [
          ...new Set(
            batch
              .filter((item) => item.category === "stage" && item.target)
              .map((item) => getId(item.target))
          ),
        ];
  
        // AUTHORS
        const authorResults = await Promise.all(
          authorIds.map(async (id) => [
            id,
            await safeResolve(userProfile, id),
          ])
        );
  
        const authorMap = new Map(authorResults);
  
        // ARENAS
        const arenaResults = await Promise.all(
          arenaIds.map(async (id) => {
            let arena = await safeResolve(arenaById, id);
  
            const referencedPosts = batch.filter(
              (item) =>
                item.category === "arena" &&
                getId(item.target) === id &&
                item.postId
            );
  
            const missingPost =
              !arena ||
              referencedPosts.some(
                (item) => !findById(arena.posts, item.postId)
              );
  
            if (missingPost) {
              arena = await safeResolve(arenaById, id, true);
            }
  
            return [id, arena];
          })
        );
  
        const arenaMap = new Map(arenaResults);
  
        // STAGES
        const stageResults = await Promise.all(
          stageIds.map(async (id) => {
            let stage = await safeResolve(stageById, id);
  
            const referencedContestants = batch.filter(
              (item) =>
                item.category === "stage" &&
                getId(item.target) === id &&
                item.postId
            );
  
            const missingContestant =
              !stage ||
              referencedContestants.some(
                (item) => !findById(stage.contestants, item.postId)
              );
  
            if (missingContestant) {
              stage = await safeResolve(stageById, id, true);
            }
  
            return [id, stage];
          })
        );
  
        const stageMap = new Map(stageResults);
  
        return { authorMap, arenaMap, stageMap };
      };
  
      // ----------------------------------------
      // BUILD A VALID JOURNAL ENTRY
      // ----------------------------------------
  
      const buildEntry = (journal, maps) => {
        const { authorMap, arenaMap, stageMap } = maps;
  
        const author = authorMap.get(getId(journal.authorId));
  
        if (!author) return null;
  
        const entry = {
          ...journal,
          author,
        };
  
        if (journal.category === "arena") {
          const arena = arenaMap.get(getId(journal.target));
  
          if (!arena) return null;
  
          entry.arena = arena;
  
          if (journal.postId) {
            const post = findById(arena.posts, journal.postId);
  
            if (!post) return null;
  
            entry.post = {
              ...post,
              arena,
            };
          } else if (journal.type === "performance_added") {
            return null;
          }
        }
  
        if (journal.category === "stage") {
          const stage = stageMap.get(getId(journal.target));
  
          if (!stage || !journal.postId) return null;
  
          const contestant = findById(
            stage.contestants,
            journal.postId
          );
  
          if (!contestant) return null;
  
          entry.stage = stage;
          entry.contestant = contestant;
        }
  
        return entry;
      };
  
      // ----------------------------------------
      // FETCH UNTIL WE HAVE 20 VALID ENTRIES
      // OR A 21ST VALID ENTRY FOR LOOKAHEAD
      // ----------------------------------------
  
      const journals = [];
  
      let hasMore = false;
      let scanCursor = cursor;
  
      while (journals.length < PAGE_SIZE + 1) {
        const batchQuery = { ...query };
  
        if (scanCursor) {
          batchQuery.$and = [
            {
              $or: [
                { createdAt: { $lt: scanCursor.createdAt } },
                {
                  createdAt: scanCursor.createdAt,
                  _id: { $lt: scanCursor._id },
                },
              ],
            },
          ];
        }
  
        const batch = await journalModel
          .find(batchQuery)
          .sort({ createdAt: -1, _id: -1 })
          .limit(BATCH_SIZE)
          .lean();
  
        if (!batch.length) break;
  
        const maps = await resolveBatch(batch);
  
        for (const journal of batch) {
          const entry = buildEntry(journal, maps);
  
          // The 21st valid entry is only a lookahead.
          // Do not advance the cursor past it.
          if (entry && journals.length === PAGE_SIZE) {
            hasMore = true;
            break;
          }
  
          if (entry) {
            journals.push(entry);
          }
  
          // Advance past every consumed raw document,
          // including entries that could not be resolved.
          scanCursor = {
            createdAt: journal.createdAt,
            _id: journal._id,
          };
        }
  
        if (hasMore || batch.length < BATCH_SIZE) break;
      }
  
      // ----------------------------------------
      // RETURN PAGINATION
      // ----------------------------------------
  
      const nextCursor =
        hasMore && scanCursor
          ? Buffer.from(
              JSON.stringify({
                createdAt: scanCursor.createdAt,
                _id: scanCursor._id.toString(),
              })
            ).toString("base64url")
          : null;
  
      return res.status(200).json({
        journals,
        hasMore,
        nextCursor,
      });
  
    } catch (error) {
      console.error("getFriendsJournal error:", error);
  
      return res.status(500).json({
        error: "Failed to retrieve friends journal",
      });
    }
  };
  


  
export const getJournalPerformances = async (req, res) => {
    try {
      const userId = req.params.id;
  
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ error: "Invalid user ID" });
      }
  
      const LIMIT = 50;
      const BATCH_SIZE = 50;
  
      const currentUserId = new mongoose.Types.ObjectId(userId);
  
      // ----------------------------------------
      // GET FRIENDS
      // ----------------------------------------
  
      const friendsResult = await userFriends(userId);
  
      const friendIds = [
        ...new Set(
          (friendsResult?.users || [])
            .map((friend) => friend._id?.toString())
            .filter(
              (id) =>
                id &&
                mongoose.Types.ObjectId.isValid(id) &&
                id !== userId
            )
        ),
      ].map((id) => new mongoose.Types.ObjectId(id));
  
      // ----------------------------------------
      // BUILD ACCESS QUERY
      // ----------------------------------------
  
      const feedSources = [
        {
          authorId: currentUserId,
        },
  
        ...(friendIds.length
          ? [
              {
                authorId: { $in: friendIds },
                visibility: { $in: ["public", "friends"] },
              },
            ]
          : []),
      ];
  
      const query = {
        isDeleted: false,
        category: "arena",
        type: "performance_added",
        $or: feedSources,
      };
  
      // ----------------------------------------
      // HELPERS
      // ----------------------------------------
  
      const getId = (value) => value?.toString();
  
      const findById = (items, id) =>
        items?.find(
          (item) => getId(item._id) === getId(id)
        ) || null;
  
      const safeResolve = async (resolver, id, refresh = false) => {
        try {
          return await resolver(id, refresh);
        } catch (error) {
          console.error(
            `Journal performance resolution failed (${id}):`,
            error
          );
  
          return null;
        }
      };
  
      // ----------------------------------------
      // RESOLVE A RAW BATCH
      // ----------------------------------------
  
      const resolveBatch = async (batch) => {
        const authorIds = [
          ...new Set(
            batch.map((item) => getId(item.authorId))
          ),
        ];
  
        const arenaIds = [
          ...new Set(
            batch
              .filter((item) => item.target)
              .map((item) => getId(item.target))
          ),
        ];
  
        // AUTHORS
        const authorResults = await Promise.all(
          authorIds.map(async (id) => [
            id,
            await safeResolve(userProfile, id),
          ])
        );
  
        const authorMap = new Map(authorResults);
  
        // ARENAS
        const arenaResults = await Promise.all(
          arenaIds.map(async (id) => {
            let arena = await safeResolve(arenaById, id);
  
            const referencedPosts = batch.filter(
              (item) =>
                getId(item.target) === id &&
                item.postId
            );
  
            const missingPost =
              !arena ||
              referencedPosts.some(
                (item) =>
                  !findById(arena.posts, item.postId)
              );
  
            if (missingPost) {
              arena = await safeResolve(arenaById, id, true);
            }
  
            return [id, arena];
          })
        );
  
        const arenaMap = new Map(arenaResults);
  
        return { authorMap, arenaMap };
      };
  
      // ----------------------------------------
      // BUILD PERFORMANCE
      // ----------------------------------------
  
      const buildPerformance = (journal, maps) => {
        const author = maps.authorMap.get(
          getId(journal.authorId)
        );
  
        const arena = maps.arenaMap.get(
          getId(journal.target)
        );
  
        if (!author || !arena || !journal.postId) {
          return null;
        }
  
        const post = findById(
          arena.posts,
          journal.postId
        );
  
        if (!post) return null;
  
        return {
          ...post,
          arena,
          journalEntryId: journal._id,
          journalCreatedAt: journal.createdAt,
          journalAuthor: author,
        };
      };
  
      // ----------------------------------------
      // FETCH UNTIL WE HAVE 50 VALID PERFORMANCES
      // ----------------------------------------
  
      const performances = [];
  
      let scanCursor = null;
  
      while (performances.length < LIMIT) {
        const batchQuery = { ...query };
  
        if (scanCursor) {
          batchQuery.$and = [
            {
              $or: [
                {
                  createdAt: {
                    $lt: scanCursor.createdAt,
                  },
                },
                {
                  createdAt: scanCursor.createdAt,
                  _id: {
                    $lt: scanCursor._id,
                  },
                },
              ],
            },
          ];
        }
  
        const batch = await journalModel
          .find(batchQuery)
          .sort({
            createdAt: -1,
            _id: -1,
          })
          .limit(BATCH_SIZE)
          .lean();
  
        if (!batch.length) break;
  
        const maps = await resolveBatch(batch);
  
        for (const journal of batch) {
          const performance = buildPerformance(
            journal,
            maps
          );
  
          if (performance) {
            performances.push(performance);
          }
  
          scanCursor = {
            createdAt: journal.createdAt,
            _id: journal._id,
          };
  
          if (performances.length === LIMIT) {
            break;
          }
        }
  
        if (batch.length < BATCH_SIZE) break;
      }
  
      // ----------------------------------------
      // RETURN
      // ----------------------------------------
  
      return res.status(200).json({
        performances,
        count: performances.length,
      });
  
    } catch (error) {
      console.error("getJournalPerformances error:", error);
  
      return res.status(500).json({
        error: "Failed to retrieve Journal performances",
      });
    }
  };
  