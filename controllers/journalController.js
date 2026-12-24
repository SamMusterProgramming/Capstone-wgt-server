import mongoose from "mongoose";
import userFriends from "../redisCash/users/userFriends.js";
import arenaById from "../redisCash/arenas/arenaById.js";
import stageById from "../redisCash/stages/stageById.js";
import journalModel from "../models/journalSchema.js";
import userProfile from "../redisCash/users/userProfile.js";





export const getFriendsJournal = async (req, res) => {
    try {
      const userId = req.params.id;
  
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ error: "Invalid user ID" });
      }
  
      // ----------------------------------------
      // GET FRIENDS
      // ----------------------------------------
  
      const friendsResult = await userFriends(userId);
      const friends = friendsResult?.users || [];
  
      const friendIds = friends
        .map((friend) => friend._id?.toString())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
  
      if (!friendIds.length) {
        return res.status(200).json({
          journals: [],
          hasMore: false,
        });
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
      // FETCH AND RESOLVE IN BATCHES
      // ----------------------------------------
  
      const PAGE_SIZE = 20;
      const journals = [];
  
      let cursor = null;
      let hasMore = false;
  
      while (journals.length < PAGE_SIZE + 1) {
        const query = {
          authorId: { $in: friendIds },
          visibility: { $in: ["public", "friends"] },
          isDeleted: false,
        };
  
        // Stable cursor pagination
        if (cursor) {
          query.$or = [
            { createdAt: { $lt: cursor.createdAt } },
            {
              createdAt: cursor.createdAt,
              _id: { $lt: cursor._id },
            },
          ];
        }
  
        const batch = await journalModel
          .find(query)
          .sort({ createdAt: -1, _id: -1 })
          .limit(PAGE_SIZE)
          .lean();
  
        if (!batch.length) break;
  
        cursor = {
          createdAt: batch[batch.length - 1].createdAt,
          _id: batch[batch.length - 1]._id,
        };
  
        // ----------------------------------------
        // COLLECT UNIQUE IDS
        // ----------------------------------------
  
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
  
        // ----------------------------------------
        // RESOLVE AUTHORS
        // ----------------------------------------
  
        const authorResults = await Promise.all(
          authorIds.map(async (id) => [
            id,
            await safeResolve(userProfile, id),
          ])
        );
  
        const authorMap = new Map(authorResults);
  
        // ----------------------------------------
        // RESOLVE ARENAS
        // Refresh if a referenced post is missing
        // ----------------------------------------
  
        const arenaResults = await Promise.all(
          arenaIds.map(async (id) => {
            let arena = await safeResolve(arenaById, id);
  
            if (arena) {
              const referencedPosts = batch.filter(
                (item) =>
                  item.category === "arena" &&
                  getId(item.target) === id &&
                  item.postId
              );
  
              const missingPost = referencedPosts.some(
                (item) => !findById(arena.posts, item.postId)
              );
  
              if (missingPost) {
                arena =
                  (await safeResolve(arenaById, id, true)) || arena;
              }
            }
  
            return [id, arena];
          })
        );
  
        const arenaMap = new Map(arenaResults);
  
        // ----------------------------------------
        // RESOLVE STAGES
        // Refresh if a referenced contestant is missing
        // ----------------------------------------
  
        const stageResults = await Promise.all(
          stageIds.map(async (id) => {
            let stage = await safeResolve(stageById, id);
  
            if (stage) {
              const referencedContestants = batch.filter(
                (item) =>
                  item.category === "stage" &&
                  getId(item.target) === id &&
                  item.postId
              );
  
              const missingContestant = referencedContestants.some(
                (item) => !findById(stage.contestants, item.postId)
              );
  
              if (missingContestant) {
                stage =
                  (await safeResolve(stageById, id, true)) || stage;
              }
            }
  
            return [id, stage];
          })
        );
  
        const stageMap = new Map(stageResults);
  
        // ----------------------------------------
        // BUILD FRONTEND-READY JOURNAL ENTRIES
        // ----------------------------------------
  
        for (const journal of batch) {
          const author = authorMap.get(getId(journal.authorId));
  
          // Author must still exist
          if (!author) continue;
  
          const entry = {
            ...journal,
            author,
          };
  
          // --------------------------------------
          // ARENA JOURNAL
          // --------------------------------------
  
          if (journal.category === "arena") {
            const arena = arenaMap.get(getId(journal.target));
  
            if (!arena) continue;
  
            entry.arena = arena;
  
            if (journal.postId) {
              const post = findById(arena.posts, journal.postId);
  
              if (!post) continue;
  
              entry.post = post;
            } else if (journal.type === "performance_added") {
              continue;
            }
          }
  
          // --------------------------------------
          // STAGE JOURNAL
          // --------------------------------------
  
          else if (journal.category === "stage") {
            const stage = stageMap.get(getId(journal.target));
  
            if (!stage || !journal.postId) continue;
  
            const contestant = findById(
              stage.contestants,
              journal.postId
            );
  
            if (!contestant) continue;
  
            entry.stage = stage;
            entry.contestant = contestant;
          }
  
          // Generic posts and entries without an
          // Arena/Stage category retain their own
          // text and media.
  
          journals.push(entry);
  
          if (journals.length === PAGE_SIZE + 1) {
            hasMore = true;
            break;
          }
        }
      }
  
      // ----------------------------------------
      // RETURN 20 NEWEST VALID ENTRIES
      // ----------------------------------------
  
      return res.status(200).json({
        journals: journals.slice(0, PAGE_SIZE),
        hasMore,
      });
  
    } catch (error) {
      console.error("getFriendsJournal error:", error);
  
      return res.status(500).json({
        error: "Failed to retrieve friends journal",
      });
    }
  };
  