import mongoose from "mongoose"
import arenaModel from "../models/arena.js"
import arenaPostModel from "../models/arenaPost.js"
import { deleteFileFromB2_Private, deleteFileFromB2_Public, getPublicUrlFromB2, getSignedUrlFromB2 } from "../utilities/blackBlazeb2.js"
import localArenas from "../redisCash/arenas/localArenas.js"
import userArenas from "../redisCash/arenas/userArenas.js"
import redis from "../config/redis.js"
import arenaFollowerModel from "../models/arena/arenaFollower.js"
import arenaStarModel from "../models/arena/arenaStar.js"
import arenaPostFireModel from "../models/arena/postArena/arenaPostFire.js"
import arenaById from "../redisCash/arenas/arenaById.js"
import postCommentArena from "../redisCash/arenas/postCommentArena.js"
import arenaPostCommentModel from "../models/arena/postArena/arenaPostComment.js"
import { getSpotlightRegion } from "../utilities/helper.js"
import updateSpotlightInteractionCache from "../redisCash/spotlight/performances/updates/updateSpotlightInteractionCache.js"
import removeSpotlightPerformance from "../redisCash/spotlight/performances/updates/removeSpotlightPerformance.js"
import { broadcastNotification, emitCommentsNotification, emitFiresNotification, emitFollowersNotification, emitNotification, emitStarrersNotification, emitVotesNotification } from "./notificationController.js"
import friendModel from "../models/friends.js"
import followerModel from "../models/followers.js"
import userFollowedArenas from "../redisCash/arenas/getUserFollowedArenas.js"
import userSpotlights from "../redisCash/users/userSpotlights.js"
import createJournalEntry from "../service/journalService.js"
import journalModel from "../models/journalSchema.js"


export const SPOTLIGHT_THRESHOLD = 250;

export const recalculateSpotlightScore = (post) => {
    const engagement =
      (post.viewCount * 0.05) +
      (post.fireCount * 4) +
      (post.commentCount * 8) +
      (post.shareCount * 12);

    const ageDays =
      (Date.now() - new Date(post.createdAt).getTime()) /
      (1000 * 60 * 60 * 24);
  
    const decay = 1 / (1 + ageDays * 0.15);
  
    const freshness =
      ageDays < 1
        ? 1.25
        : ageDays < 3
        ? 1.12  
        : 1;
  
    const score = Math.round(
      engagement * decay * freshness
    );
    return score;
  };

export const createArena = async (req, res) => {
   try {
    const userId = req.params.id
    const {arenaName,
            talentType,
            region,
            biography,
            description,
            coverImage ,
            profileImage ,
            customCoverImage ,
            customProfileImage
          } = req.body   
    const existArena = await arenaModel.findOne({
        owner_id:userId,
        talentType
    })
    if(existArena) return res.json({ message:"arena exists already"})

    let coverImageToUpdate = coverImage
    let profileImageToUpdate = profileImage

    if (customCoverImage) 
      {
          const signedUrl = await getPublicUrlFromB2(coverImage.fileName);
          const cdnUrl = signedUrl.replace(
          "https://f005.backblazeb2.com",
          "https://cdn.challenmemey.com"
          );
          coverImageToUpdate = {...coverImage , publicUrl : cdnUrl }
      }

      if (customProfileImage) 
        {
            const signedUrl = await getPublicUrlFromB2(profileImage.fileName);
            const cdnUrl = signedUrl.replace(
            "https://f005.backblazeb2.com",
            "https://cdn.challenmemey.com"
            );
            profileImageToUpdate  = {...profileImage , publicUrl : cdnUrl }
        }

    const arena = await arenaModel.create({
        owner_id : userId ,
        arenaName,
        talentType,  
        region,
        biography,
        description,
        profileImage : profileImageToUpdate ,
        coverImage : coverImageToUpdate
    })

     // Create journal entry after successful Arena creation.
     try {
      const journalMedia = coverImageToUpdate?.publicUrl
        ? [
            {
              type: "image",
              url: coverImageToUpdate.publicUrl,
              thumbnail: coverImageToUpdate.publicUrl,
            },
          ]
        : [];

      await createJournalEntry({
        authorId: userId,
        type: "arena_created",
        category: "arena",
        text: "Created a new arena.",
        media: journalMedia,
        target: arena._id,
        targetModel: "Arena",
        visibility: "friends",
      });
    } catch (journalError) {
      console.error("Arena journal creation failed:", journalError);
    }
    

    const arenas = await userArenas(userId , true)
    const friend = await friendModel.findOne({
      user_id: userId
    });
    const friends = friend?.friends || [];
    const follow = await followerModel.findOne({
      user_id: userId
    });
    const followers = follow?.followers || [];
    const audienceSet = new Set();
    // helper to safely add ids
    const addToSet = (arr, field = null) => {
      arr?.forEach(item => {
        const id = field ? item?.[field] : item;
        if (!id) return;
        const strId = id.toString();
        if (strId !== userId) {
          audienceSet.add(strId);
        }
      });
    };

    // merge all groups
    addToSet(friends);
    addToSet(followers);
    const audience = Array.from(audienceSet);
    // final array
    await broadcastNotification(
        audience,
        userId ,
        "arena" ,
        "arena_created",
        {
          _id: arena._id,
          name: arena.arenaName,
          region: arena.region,
          talent : arena.talentType,
        }
      )  
    await emitNotification (
      userId,
      null,
      "arena" , 
      "arena_created",
      {   
        _id: arena._id,
        name: arena.arenaName,
        region: arena.region,
        talent : arena.talentType,
      }
    )

    return res.json({
        arenas:arenas,
        selectedArena:arenas.find ( a => a._id.toString() === arena._id.toString())
    })
   } catch (error) {
      console.log(error)
   }
}

export const updateArena = async (
    req,
    res
  ) => {
    try {
      const arena_id = req.params.id
      const {
        userId,
        biography,
        description,
        profileImage,
        coverImage,
        profileImageToDelete,
        coverImageToDelete
      } = req.body
      const updateData = {};

      if (biography !== undefined)   updateData.biography = biography;
      if (description !== undefined) updateData.description = description;
      if ( profileImage?.fileId !== undefined)
        {
          const signedUrl = await getPublicUrlFromB2(profileImage.fileName);
          const cdnUrl = signedUrl.replace(
          "https://f005.backblazeb2.com",
          "https://cdn.challenmemey.com"
          );
          updateData.profileImage = {
             publicUrl : cdnUrl ,
             fileId : profileImage.fileId,
             fileName : profileImage .fileName
          }

          if (profileImageToDelete?.fileId && profileImageToDelete?.fileName) {
      
            deleteFileFromB2_Public(profileImageToDelete.fileName, profileImageToDelete.fileId)
              .catch(err => console.error("Delete error:", err));
          }

        }

      if (coverImage?.fileId !== undefined ) 
        {
            const signedUrl = await getPublicUrlFromB2(coverImage.fileName);
            const cdnUrl = signedUrl.replace(
            "https://f005.backblazeb2.com",
            "https://cdn.challenmemey.com"
            );
            updateData.coverImage = {
                publicUrl : cdnUrl ,
                fileId : coverImage.fileId,
                fileName : coverImage.fileName
            }

            if (coverImageToDelete?.fileId && coverImageToDelete?.fileName) {

              deleteFileFromB2_Public(coverImageToDelete.fileName, coverImageToDelete.fileId)
                .catch(err => console.error("Delete error:", err));
            }

        }
      const arena = await arenaModel.findOneAndUpdate(
        {
            _id: arena_id,
            owner_id: userId,
        },
        {
            $set: updateData,
        },
        {
            new: true,
        }
      );
      
     if (!arena) {
        return res.status(404).json({
          message: "Arena not found",
        });
     }

     await redis.del(
        `user_arenas_${userId}`
      );
  
      await redis.del(
        `local_arenas_${arena.region}`
      );
      await redis.del(
        `arena:${arena._id}`
      );

      const freshArenas = await userArenas(
                        userId,
                        true // refreshCache
                    );

      return res.status(200).json({
         arenas : freshArenas ,
         selectedArena : freshArenas.find ( a => a._id.toString() === arena._id.toString()) 
      });
  
    } catch (error) {
      console.error(
        "editArena error:",
        error
      );
      return res.status(500).json({
        success: false,
        message:
          "Failed to update arena",
      });
    }
  };

export const deleteArena = async (req, res) => {
    try {
        const  arena_id  = req.params.id;
        const {userId} = req.body
        if (!arena_id) {
          return res.status(400).json({
            success: false,
            message: "arena_id is required",
          });
        }
        const arena =
          await arenaModel.findById(
            arena_id
          );
    
        if (!arena) {
          return res.status(404).json({
            success: false,
            message: "Arena not found",
          });
        }
        // delete performances
        await arenaPostModel.deleteMany({
          _id: {
            $in: arena.posts || [],
          },
        });
        //delete media
        if (arena.profileImage?.fileId && arena.profileImage?.fileName) {

          deleteFileFromB2_Public(arena.profileImage.fileName, arena.profileImage.fileId)
            .catch(err => console.error("Delete error:", err));
         }

        if (arena.coverImage?.fileId && arena.coverImage?.fileName) {
        
          deleteFileFromB2_Public(arena.coverImage.fileName, arena.coverImage.fileId)
            .catch(err => console.error("Delete error:", err));
         }
    
        // delete arena
        await arenaModel.findByIdAndDelete(
          arena_id
        );
    
        // optional cache cleanup
        await redis.del(
        `local_arenas_${arena.region}`
        );
        await redis.del(
        `user_arenas_${arena.owner_id}`
        );
        await redis.del(
          `arenas:${arena._id}`
          );
        await journalModel.deleteMany({
          category: "arena",
          target: arena._id,
        });

        const arenas = await userArenas(userId , true)
        return res.json({
        arenas,
        selectedArena: arenas.length !== 0 ? arenas[0] : null
        });
      } catch (error) {
        console.error(
          "deleteArena error:",
          error
        );
        return res.status(500).json({
          success: false,
          message:
            "Failed to delete arena",
        });
      }
 }

export const getArenaByUser = async (req, res) => {
    try {
     const userId = req.params.id
     const arenas = await userArenas(userId , true)
     return res.json(arenas)
    } catch (error) {
       console.log(error)
    }
}

export const getSpotlightByUser = async (req, res) => {
  try {
    console.log("here i am ",req.params.id)
   const userId = req.params.id
   const spotlights = await userSpotlights(userId , true)
   return res.json(spotlights)
  } catch (error) {  
     console.log(error)  
  }
}

// export const getArenaByProfile = async (req, res) => {
//     try {
//      const userId = req.params.id
//      const {requesterId} = req.body
//      const arenas = await userArenas(userId , false)
//      return res.json(arenas)
//     } catch (error) {
//        console.log(error)
//     }
// }

export const getArenaByProfile = async (req, res) => {
    try {
        const userId = req.params.id;
        const { requesterId } = req.body;
        const arenas = await userArenas(userId, false);
        if (!requesterId || arenas.length === 0) {
            return res.json(arenas);
        }   
       
        const arenaIds = arenas.map(arena => arena._id);
        const [followers, stars] = await Promise.all([
            arenaFollowerModel.find(
                {
                    user_id: requesterId,
                    arena_id: { $in: arenaIds },
                },
                {
                    arena_id: 1,
                    _id: 0,
                }
            ),  
            arenaStarModel.find(
                {
                    user_id: requesterId,
                    arena_id: { $in: arenaIds },
                },
                {  
                    arena_id: 1,
                    _id: 0,
                }
            ),
        ]);
        const followedSet = new Set(
            followers.map(item => item.arena_id.toString())
        );
        const starredSet = new Set(
            stars.map(item => item.arena_id.toString())
        );
        const result = arenas.map(arena => ({
            ...arena,
            isFollower: followedSet.has(arena._id.toString()),
            isStarred: starredSet.has(arena._id.toString()),
        }));
        return res.json(result);
    } catch (error) {
        console.log(error);
        return res.status(500).json({
            success: false,
        });
    }
};

export const getArenaById = async (req, res) => {
  try {
   const {
      userId,
      arenaId
   } = req.query;
   const arena = await arenaById(arenaId , false)
   if (!arena) {
    return res.status(404).json({
        message: "Arena not found"
    });
   }
   const [follower, star] = await Promise.all([
            arenaFollowerModel.exists({
                user_id: userId,
                arena_id: arenaId
            }),
            arenaStarModel.exists({
                user_id: userId,
                arena_id: arenaId
            })

        ]);
        const updatedArena = {
            ...arena,
            isFollower: !!follower,
            isStarred: !!star
   };

   return res.json(updatedArena)

  } catch (error) {
     console.log(error)
  }
}


// export const getLocalArenas = async (req, res) => {
//   try {   
//     const countryCode  = req.params.id
//     const { userId } = req.body;
//     const arenas = await localArenas(countryCode , true)
//     return res.status(200).json(arenas);
//   } catch (err) {
//     console.log(err);
//     return res.status(500).json({
//       message: "Failed to load local arenas",
//     });
//   }
// };



export const getLocalArenas = async (req, res) => {
  try {
    const countryCode = req.params.id;

    const {
      cursor = null,
      limit = 10,
      talentType = null,
    } = req.query;

    const result = await localArenas(
      countryCode,
      cursor,
      limit,
      false,
      talentType
    );

    return res.status(200).json(result);

  } catch (err) {
    console.error("Get local arenas error:", err);

    if (err.code === "INVALID_CURSOR") {
      return res.status(400).json({
        message: "Invalid pagination cursor",
      });
    }

    return res.status(500).json({
      message: "Failed to load local arenas",
    });
  }
};



export const getUserFollowedArenas = async (req, res) => {
  try {
    const { userId, page = 1 } = req.query;
    const followedArenaIds = await userFollowedArenas(userId);
    if (!followedArenaIds?.length) {
      return res.status(200).json([]);
    }
    const arenas = await Promise.all(
      followedArenaIds.map((arenaId) =>
        arenaById(arenaId.toString(), false)
      )
    );

    return res.status(200).json(
      arenas.filter(Boolean)
    );

  } catch (error) {
    console.error("Get followed arenas error:", error); 
    return res.status(500).json({
      message: "Server error",
    });
  }
};



//star arena , toggleStar
export const isUserStarredArena = async (req, res) => {
    try {
      const { arenaId, userId } = req.body;
      const exists = await arenaStarModel.exists({
        arena_id: arenaId,
        user_id: userId,
      });
      return res.json(exists);
    } catch (error) {
      console.error(error);
      return res.status(500).json(false);
    }
};

export const toggleArenaStar = async (req, res) => {
    try {
      const { arenaId, userId , userName } = req.body;
      const existing = await arenaStarModel.findOne({
        arena_id: arenaId,
        user_id: userId,
      });
      let starred = false;
      if (existing) {
        await arenaStarModel.deleteOne({
          _id: existing._id,
        });
        await arenaModel.findByIdAndUpdate(
          arenaId,
          {
            $inc: {
              starCount: -1,
            },
          },
          {new:true}
        );
  
      } else {
        await arenaStarModel.create({
          arena_id: arenaId,
          user_id: userId,
        });
        await arenaModel.findByIdAndUpdate(
          arenaId,
          {
            $inc: {
              starCount: 1,
            },
          },
          {new:true}
        );
        starred = true;
      }
    //   await redis.del(`arena_${arenaId}`);
      const arena = await arenaById(arenaId,true)
      const freshArena = {...arena, isStarred:starred}
      if (!existing && arena.owner_id.toString() !== userId) {
        const notification = await emitStarrersNotification( 
          arena.owner_id,
          null,
          "arena",
          "star_arena", 
          {
          _id: arena._id,
          name: arena.arenaName,
          region:arena.region,
          talent : arena.talentType,
          total_starrers: 1,
          recent_starrers: [
            {
              starrer_id : userId,
              starrer_name : userName
            }
          ],
          }
      )
      }

      return res.json(freshArena);
    } catch (error) {
      console.error(error);
      return res.status(500).json({
        success: false,
      });
    }
  };

//following , 
  export const isUserFollowingArena = async (req, res) => {
    try {
      const { arenaId, userId } = req.body;
      const exists = await arenaFollowerModel.exists({
        arena_id: arenaId,
        user_id: userId,
      });
      return res.json(exists);
    } catch (error) {
      console.error(error);
      return res.status(500).json(false);
    }
  };
  
//   export const toggleArenaFollower = async (req, res) => {
//     try {
//       const  arenaId  = req.params.id;
//       const { userId } = req.body;
//       const arena = await arenaModel.findById(arenaId);
//       if (!arena) {
//         return res.status(404).json({
//           success: false,
//           message: "Arena not found",
//         });
//       }
//       const alreadyStarred = arena.followers.some(
//         starId => starId.toString() === userId
//       );
//       let query = {}
//       if (alreadyStarred) {
//         query = {
//             $pull: {
//               followers : userId,
//             },
//           }
//       }else {
//         query =  {
//             $addToSet: {
//               followers : userId,
//             },
//           }
//       }
//       const newArena =  await arenaModel.findByIdAndUpdate(
//         arenaId,
//         query,
//         { new: true }
//       );
//       return res.status(200).json(newArena)
//     } catch (error) {
//       console.error(error);
//       return res.status(500).json({
//         success: false,
//         message: "Server error",
//       });
//     }
//   };
 
export const toggleArenaFollower = async (req, res) => {
    try {
      const { arenaId, userId ,userName } = req.body;
      const existing = await arenaFollowerModel.findOne({
        arena_id: arenaId,
        user_id: userId,
      });
      let following = false;
      if (existing) {
        await arenaFollowerModel.deleteOne({
          _id: existing._id,
        });
         await arenaModel.findByIdAndUpdate(
          arenaId,
          {
            $inc: {
              followerCount: -1,
            },
          },
          {new:true}
        );
      } else {
         await arenaFollowerModel.create({
          arena_id: arenaId,
          user_id: userId,
        });
         await arenaModel.findByIdAndUpdate(
          arenaId,
          {
            $inc: {
              followerCount: 1,
            },
          },
          {new:true}
        );
        following = true;
      }
      // invalidate cache
      //   await redis.del(`arena_${arenaId}`);
      const arena = await arenaById(arenaId,true)
      const freshArena = {...arena, isFollower:following}
      
      if (!existing && arena.owner_id.toString() !== userId) {
        const notification = await emitFollowersNotification( 
          arena.owner_id,
          null,
          "arena",
          "follow_arena",
          {
          _id: arena._id,
          name: arena.arenaName,
          region:arena.region,
          talent : arena.talentType,
          total_followers: 1,
          recent_followers: [
            {
              follower_id : userId,
              follower_name : userName
            }
          ],
          }
      )
      }
      return res.json(freshArena);
    } catch (error) {
      console.error(error);
      return res.status(500).json({
        success: false,
      });
    }
  };

 export const getPostsArena = async (req, res) => {
    try {
        const arenaId = req.params.id
        const posts = await arenaPostModel
        .find({
          arena_id: arenaId,
        })
        .sort({
          createdAt: -1,
        });
        return res.json(posts)
    } catch (error) {
       console.log(error)
    }
 }
 
 export const addPerformanceToArena = async (req, res) => {
    try {
     const arenaId = req.params.id
     const {owner_id,description,video,thumbnail,region} = req.body
     // GENERATE URLS
     const thumbnailSignedUrl =
     await getPublicUrlFromB2(thumbnail.fileName);
     const thumbNailCdnUrl =
     thumbnailSignedUrl.replace(
        "https://f005.backblazeb2.com",
        "https://cdn.challenmemey.com"
     );
     const signedUrl =
     await getSignedUrlFromB2(video.fileName);
     const cdnUrl =
     signedUrl.replace(
        "https://f005.backblazeb2.com",
        "https://cdn.challenmemey.com"
     );
     const post = await arenaPostModel.create({
        arena_id: arenaId,
        owner_id,
        caption: description,
        spotlightRegion : getSpotlightRegion(region),
        spotlightCountry : region,
        media: {
            video: {
              cdnUrl: cdnUrl,
              fileId: video.fileId,
              fileName: video.fileName
            },
            thumbnail: {
              cdnUrl: thumbNailCdnUrl,
              fileId: thumbnail.fileId,
              fileName : thumbnail.fileName
            },
          },
      });
      await post.save()
      const arena = await arenaModel.findByIdAndUpdate(
        arenaId,
        {
          $push: {
            posts: post._id,
          },
          $inc: {
            postCount: 1,
          },
        },
        {new : true}
      );

      // ----------------------------------------
    // CREATE JOURNAL ENTRY
    // ----------------------------------------

      if (arena) {
        try {
          await createJournalEntry({
            authorId: owner_id,
            type: "performance_added",
            category: "arena",
            text: "posted a  new performance in their arena.",
            media: [
              {
                type: "video",
                url: cdnUrl,
                thumbnail: thumbNailCdnUrl,
              },
            ],
            target: arena._id,
            targetModel: "Arena",
            postId: post._id,
            visibility: "friends",
          });
        } catch (journalError) {
          console.error(
            "Arena performance journal creation failed:",
            journalError
          );
        }
      }

      
      let userIds = (await arenaFollowerModel.distinct(
        "user_id",
        { arena_id:arena._id }
      )).map(id => id.toString());
      userIds = userIds.filter(id => id !== owner_id)
      await broadcastNotification(
                                  userIds ,
                                  owner_id ,
                                  "arena" ,
                                  "performance_added",
                                  {
                                  _id: arena._id,
                                  name: arena.arenaName,
                                  region: arena.region,
                                  talent : arena.talentType,
                                  postId: post._id 
                                  }
                                  )    
      await emitNotification (
        owner_id,
        null,
        "arena" , 
        "performance_added",
        {
          _id: arena._id,
          name: arena.arenaName,
          region: arena.region,region,
          talent : arena.talentType,
          postId: post._id 
        }
        )
        
      const arenas = await userArenas(owner_id , true)
      const selectedArena = await arenaById(arena._id , true)
      return res.json({
                      arenas:arenas,
                      selectedArena:selectedArena//s.find( a => a._id.toString() === arena._id.toString())
                    })
    } catch (error) {
       console.log(error)
    }
 }

 export const deletePostFromArena = async (req, res) => {
    try {
      const  postId  = req.params.id;
      const post = await arenaPostModel.findById(postId);
      if (!post) {
        return res.status(404).json({
                                        message:
                                        "Post not found",
                                    });
      }
      const media = post.media;
      let filesToDelete = []
      if (media.video?.fileId) {
         filesToDelete.push(
           deleteFileFromB2_Private(
              media.video?.fileName,
              media.video?.fileId
           )
         );  
      }
      if (media.thumbnail?.fileId) {
         filesToDelete.push(
           deleteFileFromB2_Public(
              media.thumbnail.fileName,
              media.thumbnail.fileId
            )
         );     
      }
      await Promise.all(filesToDelete);

      await Promise.all([
        // remove all fires
        arenaPostFireModel.deleteMany({
          post_id:postId,
        }),
        // remove all comments
        arenaPostCommentModel.deleteMany({
          post_id:postId,
        }),
      ]);

      const updatedArena =
      await arenaModel.findByIdAndUpdate(
        post.arena_id,
        {
            $pull: {
            posts: post._id,
            },
            $inc: {
                postCount: -1,
            },
        },
        {
            new: true,
        }
      );
      await arenaPostModel.findByIdAndDelete(postId);
      await redis.del(
        `post_comments_${postId}`
      );
      await redis.del(
        `arena_${post.arena_id}`
      );
      await journalModel.deleteMany({
        category: "arena",
        target: post.arena_id,
        postId: postId,
      });
      const arenas = await userArenas(post.owner_id , true)
      const arena = await arenaById(post.arena_id , true)
      await removeSpotlightPerformance(post);
      return res.json({
        arenas:arenas,
        selectedArena: arena
      })
    } catch (error) {
       console.log(error)
    }
 }



 // user fire the performance , toggling 

 export const isUserFiredPost = async (req, res) => {
    try {

        const { postId, userId } = req.body;
        const fired = await arenaPostFireModel.exists({
            post_id: postId,
            user_id: userId,
        });
        return res.json(fired);
    } catch (error) {
        console.error(error);
        return res.status(500).json(false);
    }
};


export const toggleFirePost = async (req, res) => {
    try {
        const { postId, userId,userName } = req.body;
        const existing = await arenaPostFireModel.findOne({
            post_id: postId,
            user_id: userId,
        });
        let active = false;
        let count = 0;
        let post = {}
        if (existing) {
            await arenaPostFireModel.deleteOne({
                _id: existing._id,
            });
             post = await arenaPostModel.findByIdAndUpdate(
                postId,
                {
                    $inc: {
                        fireCount: -1,
                    },
                },
                {
                    new: true,
                    // select: "fireCount arena_id",
                }
            );
            count = post?.fireCount;
            // await redis.del(`arena_posts_${post.arena_id}`);

        } else {
            await arenaPostFireModel.create({
                post_id: postId,
                user_id: userId,
            });
                post = await arenaPostModel.findByIdAndUpdate(
                postId,
                {
                    $inc: {
                        fireCount: 1,
                    },
                },
                {
                    new: true,
                    // select: "fireCount arena_id",
                }
            );
            active = true;
            count = post?.fireCount;
        }
        const arena = await arenaModel.findById(post.arena_id)
        post.spotlightRegion = getSpotlightRegion(arena.region)
        post.spotlightCountry = arena.region
        const score = recalculateSpotlightScore(post)
        post.spotlightScore = score;
        await post.save()
        await redis.del(`user_arenas_${post.owner_id.toString()}`);
        await updateSpotlightInteractionCache(post)
        if (!existing && post.owner_id.toString() !== userId) {
            const notification = await emitFiresNotification( 
              post.owner_id,
              null,
              "arena",
              "fire_received",
              {
              _id: arena._id,
              name: arena.arenaName,
              region:arena.region,
              talent:arena.talentType,
              total_fires: 1,
              recent_firers: [
                {
                  firer_id : userId,
                  firer_name : userName
                }
              ],
              postId : post._id 
              }
          )
        }
        await arenaById(post?.arena_id , true)
        return res.json({
                         active,
                         post,
                         count
                       });
    } catch (error) {
        console.error(error);
        return res.status(500).json({
            success: false,
        });
    }
};


export const addPostView = async(req,res)=>{
    const postId = req.params.id;
    const post =  await arenaPostModel.findByIdAndUpdate(
      postId,
      {
        $inc:{
          viewCount:1
        }
      }
    );
    res.json({
      success:true
    });
   }

   // comments 

   export const getArenaPostComments = async (req, res) => {
    try {
      const  postId  = req.params.id;
      const comments = await postCommentArena(postId,false);
      return res.status(200).json(comments);
    } catch (error) {
      console.log(error);
      return res.status(500).json({
        message: "Server Error",
      });
    }
  };
  

  export const addArenaPostComments = async (req, res) => {
    try {
      const  postId  = req.params.id;
      const { userId,userName , text } = req.body;
  
      if (!text?.trim()) {
        return res.status(400).json({
          message: "Comment cannot be empty.",
        });
      }
  
      const comment = await arenaPostCommentModel.create({
        post_id: postId,
        user_id: userId,
        text: text.trim(),
      });
      
      const post = await arenaPostModel.findByIdAndUpdate(
        postId,
        {
          $inc: {
            commentCount: 1,
          },
        }
      );
      const arena = await arenaModel.findById(post.arena_id)
      if(post.owner_id.toString() !== userId) {
      const notification = await emitCommentsNotification( 
        post.owner_id,
        null,
        "arena",
        "comment_received",
        {
        _id: arena._id,
        name: arena.arenaName,
        region:arena.region,
        talent:arena.talentType,
        total_commentors: 1,
        recent_commentors: [
          {
            commentor_id : userId,
            commentor_name : userName
          }
        ],
        postId : post._id 
        }
      ) 
      }
      const score = recalculateSpotlightScore(post)
      post.spotlightScore = score;
      await post.save()
      // Invalidate comments cache
      await redis.del(`post_comments_${postId}`);
      await redis.del(`user_arenas_${post.owner_id.toString()}`);
      // await updateCachedSpotlightStats (post);
      await updateSpotlightInteractionCache(post)
      const comments = await postCommentArena(postId , true)
      await arenaById(post?.arena_id , true)
      return res.status(201).json(comments);
      } catch (error) {
      console.error(error);
      return res.status(500).json({
        message: "Internal Server Error",
      });
    }
  };


  export const deleteArenaPostComment = async(req,res)=>{
    try{
      const { commentId , postId , userId }=req.body;
      if(!commentId || !postId){
        return res.status(400).json({
          message:"Missing data"
        });
      }
      const comment =  await arenaPostCommentModel.findOne({
          _id:commentId,
          post_id:postId
        });
      if(!comment){
        return res.status(404).json({
          message:"Comment not found"
        });
      }
      const post = await arenaPostModel.findById(postId);
      if(!post){
        return res.status(404).json({
          message:"Post not found"
        });
      }
      const score = recalculateSpotlightScore(post)
      post.spotlightScore = score;
      await post.save()
      await updateSpotlightInteractionCache(post)
      const isCommentOwner = comment.user_id.toString() ===userId.toString();
      const isPostOwner = post.owner_id.toString() === userId.toString();
      if( !isCommentOwner && !isPostOwner ){
        return res.status(403).json({
          message:"Not authorized"
        });
      }
      await arenaPostCommentModel.deleteOne({
        _id:commentId
      });
      await arenaPostModel.findByIdAndUpdate(
        postId,
        {
          $inc:{
            commentCount:-1
          }
        }
      );
      await redis.del(
        `post_comments_${postId}`
      );
      await redis.del(`user_arenas_${post.owner_id.toString()}`);
      const comments = await postCommentArena(postId , true)
      // await updateCachedSpotlightStats(post);
      return res.status(200).json(comments);
    }
    catch(error){
      console.log(
        "deleteArenaComment error",
        error
      );
      return res.status(500).json({
        message:"Server error"
      });
    }
  };

  // getting spotlight arenas , performances , global , regional 

  const SPOTLIGHT_PAGE_SIZE = 50;

const parseRedisValue = (value) => {
  if (!value) return null;

  return typeof value === "string"
    ? JSON.parse(value)
    : value;
};

const getPositivePage = (value) => {
  const page = Number.parseInt(value, 10);

  return Number.isInteger(page) && page > 0 ? page : 1;
};

const getSpotlightPage = async ({
  baseKey,
  page,
}) => {
  const meta = parseRedisValue(
    await redis.get(`${baseKey}:meta`)
  );

  const totalPages = Number(meta?.totalPages) || 0;

  const limit =
    Number(meta?.pageSize || meta?.limit) ||
    SPOTLIGHT_PAGE_SIZE;

  if (totalPages > 0 && page > totalPages) {
    return {
      page,
      limit,
      totalPages,
      hasMore: false,
      performances: [],
    };
  }

  const cached = parseRedisValue(
    await redis.get(`${baseKey}:page:${page}`)
  );

  const performances = Array.isArray(cached)
    ? cached
    : [];

  // Prefer metadata. The length check is a fallback for
  // older Spotlight caches that don't have metadata.
  const hasMore = totalPages > 0
    ? page < totalPages
    : performances.length >= limit;

  return {
    page,
    limit,
    totalPages,
    hasMore,
    performances,
  };
};



//   export const getGlobalSpotlightPerformances = async(req,res)=>{

//     try {

//         const page =
//             Number(req.query.page) || 1;
//         const key = `spotlight:global:page:${page}`;
//         const cached = await redis.get(key);
//         if(!cached){
//             return res.status(200).json({
//                 page,
//                 limit:50,
//                 performances:[]
//             });
        
//         }
//         const performances =
//                         typeof cached === "string"
//                         ? JSON.parse(cached)
//                         : cached;
//         return res.status(200).json({
//             page,
//             limit:50,
//             performances
//         });

//     } catch(error){
//         console.log(error);
//         res.status(500).json({
//             message:"Server error"
//         });

//     }

// }

export const getGlobalSpotlightPerformances = async (req, res) => {
  try {
    const page = getPositivePage(req.query.page);

    const result = await getSpotlightPage({
      baseKey: "spotlight:global",
      page,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("Global Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};



// export const getRegionalSpotlightPerformances = async (req,res) => {
//     try {
//         const {
//             page,
//             countryCode
//         } = req.query;
//         if(!countryCode){
//             return res.status(400).json({
//                 success:false,
//                 message:"Country code is required"
//             });
//         }
//         // Convert country code into spotlight region
//         const region =  getSpotlightRegion(countryCode);
//         if(!region){
//             return res.status(400).json({
//                 success:false,
//                 message:"Region not supported"
//             });
//         }
//         const cacheKey = `spotlight:regional:${region}:page:${page}`;
//         const cached = await redis.get(cacheKey);
//         if(!cached){
//             return res.status(200).json({
//                 success:true,
//                 message: "Regional spotlight not available",
//                 performances :[]
//             });
//         }
//         const performances =
//                         typeof cached === "string"
//                         ? JSON.parse(cached)
//                         : cached;
//         return res.status(200).json({
//             success:true,
//             region,
//             page:Number(page),
//             performances,
//             hasMore:
//             performances.length === 50
//         });
//     } catch(error){
//         console.error(
//             "Regional Spotlight Error:",
//             error
//         );
//         return res.status(500).json({
//             success:false,
//             message:"Server error"
//         });
//     }
// };

export const getRegionalSpotlightPerformances = async (req, res) => {
  try {
    const page = getPositivePage(req.query.page);

    const countryCode = req.query.countryCode
      ?.trim()
      .toUpperCase();

    if (!countryCode) {
      return res.status(400).json({
        success: false,
        message: "Country code is required",
      });
    }

    const region = getSpotlightRegion(countryCode);

    if (!region) {
      return res.status(400).json({
        success: false,
        message: "Region not supported",
      });
    }

    const result = await getSpotlightPage({
      baseKey: `spotlight:regional:${region}`,
      page,
    });

    return res.status(200).json({
      success: true,
      region,
      countryCode,
      ...result,
    });
  } catch (error) {
    console.error("Regional Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// export const getLocalSpotlightPerformances = async (req,res) => {
//   try {
//       const {
//           page,
//           countryCode
//       } = req.query;

//       if(!countryCode){
//           return res.status(400).json({
//               success:false,
//               message:"Country code is required"
//           });
//       }
      
//       const cacheKey = `spotlight:local:${countryCode}:page:${page}`;
//       const cached = await redis.get(cacheKey);
//       // console.log(cached)
//       if(!cached){
//           return res.status(200).json({
//               success:true,
//               message: "Regional spotlight not available",
//               performances :[]
//           });
//       }
//       const performances =
//                       typeof cached === "string"
//                       ? JSON.parse(cached)
//                       : cached;
//       return res.status(200).json({
//           success:true,
//           page:Number(page),
//           performances,
//           hasMore: performances.length === 50
//       });
//   } catch(error){
//       console.error(
//           "Regional Spotlight Error:",
//           error
//       );
//       return res.status(500).json({
//           success:false,
//           message:"Server error"
//       });
//   }
// };

export const getLocalSpotlightPerformances = async (req, res) => {
  try {
    const page = getPositivePage(req.query.page);

    const countryCode = req.query.countryCode
      ?.trim()
      .toUpperCase();

    if (!countryCode) {
      return res.status(400).json({
        success: false,
        message: "Country code is required",
      });
    }

    const result = await getSpotlightPage({
      baseKey: `spotlight:local:${countryCode}`,
      page,
    });

    return res.status(200).json({
      success: true,
      countryCode,
      ...result,
    });
  } catch (error) {
    console.error("Local Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};


// export const getFilteredLocalSpotlightPerformances = async (req, res) => {
//   try {
//       const {
//           countryCode,
//           talentType,
//       } = req.query;

//       if (!countryCode) {
//           return res.status(400).json({
//               success: false,
//               message: "Country code is required",
//           });
//       }

//       if (!talentType) {
//           return res.status(400).json({
//               success: false,
//               message: "Talent type is required",
//           });
//       }

//       const normalizedCountry = countryCode.toUpperCase();

//       const baseKey = `spotlight:local:${normalizedCountry}`;

//       // 1. Get spotlight metadata
//       const cachedMeta = await redis.get(`${baseKey}:meta`);

//       if (!cachedMeta) {
//           return res.status(200).json({
//               success: true,
//               performances: [],
//               total: 0,
//           });
//       }

//       const meta =
//           typeof cachedMeta === "string"
//               ? JSON.parse(cachedMeta)
//               : cachedMeta;

//       if (!meta.totalPages || meta.totalPages === 0) {
//           return res.status(200).json({
//               success: true,
//               performances: [],
//               total: 0,
//           });
//       }

//       // 2. Generate all Redis page keys
//       const pageKeys = Array.from(
//           { length: meta.totalPages },
//           (_, index) => `${baseKey}:page:${index + 1}`
//       );

//       // 3. Retrieve all pages
//       const cachedPages = await Promise.all(
//           pageKeys.map(key => redis.get(key))
//       );

//       // 4. Combine all pages
//       const allPerformances = cachedPages.flatMap(cached => {
//           if (!cached) return [];

//           return typeof cached === "string"
//               ? JSON.parse(cached)
//               : cached;
//       });

//       // 5. Filter by talent type
//       const performances = allPerformances.filter(
//           performance =>
//               performance.arena?.talentType === talentType
//       );

//       // 6. Return complete filtered results
//       return res.status(200).json({
//           success: true,
//           countryCode: normalizedCountry,
//           talentType,
//           total: performances.length,
//           performances,
//           updatedAt: meta.updatedAt || null,
//       });

//   } catch (error) {
//       console.error(
//           "Filtered Local Spotlight Error:",
//           error
//       );

//       return res.status(500).json({
//           success: false,
//           message: "Server error",
//       });
//   }
// };

export const getFilteredGlobalSpotlightPerformances = async (req, res) => {
  try {
    const countryCode = req.query.countryCode
      ?.trim()
      .toUpperCase() || null;

    const talentType = req.query.talentType?.trim();
    const page = getPositivePage(req.query.page);

    if (!talentType) {
      return res.status(400).json({
        success: false,
        message: "Talent type is required",
      });
    }

    const baseKey = "spotlight:global";

    const meta = parseRedisValue(
      await redis.get(`${baseKey}:meta`)
    );

    // Use the page size recorded by the cache writer.
    const limit =
      Number(meta?.pageSize) || SPOTLIGHT_PAGE_SIZE;

    const totalPages = Number(meta?.totalPages) || 0;

    if (!totalPages) {
      return res.status(200).json({
        success: true,
        countryCode,
        talentType,
        page,
        limit,
        totalPages: 0,
        total: 0,
        hasMore: false,
        performances: [],
        updatedAt: meta?.updatedAt || null,
      });
    }

    const pageKeys = Array.from(
      { length: totalPages },
      (_, index) => `${baseKey}:page:${index + 1}`
    );

    const cachedPages = await Promise.all(
      pageKeys.map(key => redis.get(key))
    );

    const allPerformances = cachedPages.flatMap(cached => {
      const parsed = parseRedisValue(cached);
      return Array.isArray(parsed) ? parsed : [];
    });

    const filteredPerformances = allPerformances.filter(
      performance =>
        performance.arena?.talentType === talentType
    );

    const total = filteredPerformances.length;
    const startIndex = (page - 1) * limit;

    const performances = filteredPerformances.slice(
      startIndex,
      startIndex + limit
    );

    return res.status(200).json({
      success: true,
      countryCode,
      talentType,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: startIndex + performances.length < total,
      performances,
      updatedAt: meta?.updatedAt || null,
    });

  } catch (error) {
    console.error("Filtered Global Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const getFilteredRegionalSpotlightPerformances = async (req, res) => {
  try {
    const countryCode = req.query.countryCode
      ?.trim()
      .toUpperCase();

    const talentType = req.query.talentType?.trim();
    const page = getPositivePage(req.query.page);

    if (!countryCode) {
      return res.status(400).json({
        success: false,
        message: "Country code is required",
      });
    }

    if (!talentType) {
      return res.status(400).json({
        success: false,
        message: "Talent type is required",
      });
    }

    const region = getSpotlightRegion(countryCode);

    if (!region) {
      return res.status(400).json({
        success: false,
        message: "Region not supported",
      });
    }

    const baseKey = `spotlight:regional:${region}`;

    const meta = parseRedisValue(
      await redis.get(`${baseKey}:meta`)
    );

    const limit =
      Number(meta?.pageSize) || SPOTLIGHT_PAGE_SIZE;

    const totalPages = Number(meta?.totalPages) || 0;

    if (!totalPages) {
      return res.status(200).json({
        success: true,
        region,
        countryCode,
        talentType,
        page,
        limit,
        totalPages: 0,
        total: 0,
        hasMore: false,
        performances: [],
        updatedAt: meta?.updatedAt || null,
      });
    }

    const pageKeys = Array.from(
      { length: totalPages },
      (_, index) => `${baseKey}:page:${index + 1}`
    );

    const cachedPages = await Promise.all(
      pageKeys.map(key => redis.get(key))
    );

    const allPerformances = cachedPages.flatMap(cached => {
      const parsed = parseRedisValue(cached);
      return Array.isArray(parsed) ? parsed : [];
    });

    const filteredPerformances = allPerformances.filter(
      performance =>
        performance.arena?.talentType === talentType
    );

    const total = filteredPerformances.length;
    const startIndex = (page - 1) * limit;

    const performances = filteredPerformances.slice(
      startIndex,
      startIndex + limit
    );

    return res.status(200).json({
      success: true,
      region,
      countryCode,
      talentType,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: startIndex + performances.length < total,
      performances,
      updatedAt: meta?.updatedAt || null,
    });

  } catch (error) {
    console.error("Filtered Regional Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};


// export const getFilteredGlobalSpotlightPerformances = async (req, res) => {
//   try {
//     const countryCode = req.query.countryCode
//       ?.trim()
//       .toUpperCase() || null;

//     const talentType = req.query.talentType?.trim();
//     const page = getPositivePage(req.query.page);

//     if (!talentType) {
//       return res.status(400).json({
//         success: false,
//         message: "Talent type is required",
//       });
//     }

//     const baseKey = "spotlight:global";

//     const meta = parseRedisValue(
//       await redis.get(`${baseKey}:meta`)
//     );

//     const limit =
//      Number(meta?.pageSize) || SPOTLIGHT_PAGE_SIZE;

//     const totalPages = Number(meta?.totalPages) || 0;

//     if (!totalPages) {
//       return res.status(200).json({
//         success: true,
//         countryCode,
//         talentType,
//         page,
//         limit: SPOTLIGHT_PAGE_SIZE,
//         totalPages: 0,
//         total: 0,
//         hasMore: false,
//         performances: [],
//         updatedAt: meta?.updatedAt || null,
//       });
//     }

//     const pageKeys = Array.from(
//       { length: totalPages },
//       (_, index) => `${baseKey}:page:${index + 1}`
//     );

//     const cachedPages = await Promise.all(
//       pageKeys.map(key => redis.get(key))
//     );

//     const allPerformances = cachedPages.flatMap(cached => {
//       const parsed = parseRedisValue(cached);
//       return Array.isArray(parsed) ? parsed : [];
//     });

//     const filteredPerformances = allPerformances.filter(
//       performance =>
//         performance.arena?.talentType === talentType
//     );

//     const total = filteredPerformances.length;

//     const startIndex = (page - 1) * limit;

//     const performances = filteredPerformances.slice(
//       startIndex,
//       startIndex + limit
//     );

//     return res.status(200).json({
//       success: true,
//       countryCode,
//       talentType,
//       page,
//       limit,
//       total,
//       totalPages: Math.ceil(total / limit),
//       hasMore: startIndex + performances.length < total,
//       performances,
//       updatedAt: meta?.updatedAt || null,
//     });

//   } catch (error) {
//     console.error("Filtered Global Spotlight Error:", error);

//     return res.status(500).json({
//       success: false,
//       message: "Server error",
//     });
//   }
// };



export const getFilteredLocalSpotlightPerformances = async (req, res) => {
  try {
    const countryCode = req.query.countryCode
      ?.trim()
      .toUpperCase();

    const talentType = req.query.talentType?.trim();

    const page = getPositivePage(req.query.page);

    if (!countryCode) {
      return res.status(400).json({
        success: false,
        message: "Country code is required",
      });
    }

    if (!talentType) {
      return res.status(400).json({
        success: false,
        message: "Talent type is required",
      });
    }

    const baseKey = `spotlight:local:${countryCode}`;

    const meta = parseRedisValue(
      await redis.get(`${baseKey}:meta`)
    );

    const limit =
      Number(meta?.pageSize) || SPOTLIGHT_PAGE_SIZE;

    const totalPages = Number(meta?.totalPages) || 0;

    if (!totalPages) {
      return res.status(200).json({
        success: true,
        countryCode,
        talentType,
        page,
        limit,
        totalPages: 0,
        total: 0,
        hasMore: false,
        performances: [],
        updatedAt: meta?.updatedAt || null,
      });
    }

    // Read the existing leaderboard pages.
    const pageKeys = Array.from(
      { length: totalPages },
      (_, index) => `${baseKey}:page:${index + 1}`
    );

    const cachedPages = await Promise.all(
      pageKeys.map(key => redis.get(key))
    );

    const allPerformances = cachedPages.flatMap(cached => {
      const parsed = parseRedisValue(cached);

      return Array.isArray(parsed) ? parsed : [];
    });

    // Filter the complete leaderboard before paginating.
    const filteredPerformances = allPerformances.filter(
      performance =>
        performance.arena?.talentType === talentType
    );

    const total = filteredPerformances.length;
    const startIndex = (page - 1) * limit;

    const performances = filteredPerformances.slice(
      startIndex,
      startIndex + limit
    );

    return res.status(200).json({
      success: true,
      countryCode,
      talentType,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: startIndex + performances.length < total,
      performances,
      updatedAt: meta?.updatedAt || null,
    });

  } catch (error) {
    console.error("Filtered Local Spotlight Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};