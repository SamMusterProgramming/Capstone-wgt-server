import mongoose from "mongoose"
import talentModel from "../models/talent.js"
import talentPostDataModel from "../models/talentPostData.js"
import { generateTalentStage } from "./talentController.js"
import { emitVotesNotification } from "./notificationController.js"
import StagePostVoteModel from "../models/stage/stagePost/stagePostVote.js"
import stageModel from "../models/stage.js"
import stagePostLikeModel from "../models/stage/stagePost/stagePostLike.js"
import feedByPostId from "../redisCash/stages/feedByPostId.js"
import StageFeedModel from "../models/stage/stagePost/stagePostFeed.js"
import redis from "../config/redis.js"




export const getPostById  = async(req,res)=>{
    const post_id =  req.params.id
    const talentPost = await talentPostDataModel.findOne(
        {post_id:post_id}
        )
     if(!talentPost) 
      {
        return res.json("expired")   
      }
    return res.json(talentPost)
}



export const LikePost = async(req,res)=>{
    
    const post_id =  req.params.id
    const owner_id = req.body.owner_id
    const like = {
       liker_id : req.body.liker_id
    }
    const talentPost = await talentPostDataModel.findOne(
        {post_id:post_id}
        )
    if(! talentPost) {
        return res.json("expired")
    }
    let updateQuery;
    const userLiked = talentPost.likes.find(like => like.liker_id == req.body.liker_id);
    if (userLiked) {
        updateQuery = { $pull: { likes: like } };
      } else {
        updateQuery = { $addToSet: { likes: like } }; // $addToSet ensures unique entries
      }
    const updatedPost = await talentPostDataModel.findOneAndUpdate(
        {post_id:post_id},
         updateQuery,
        { new: true } 
      );
      const talent = await talentModel.findByIdAndUpdate(
        req.body.room_id,
        {
            $set: {
              "contestants.$[item].votes":updatedPost.votes.length,
              "contestants.$[item].likes":updatedPost.likes.length,
            }
          },
          {
            arrayFilters: [{ "item.user_id": owner_id }],
            new: true 
          }
    )
    return res.json(updatedPost)
}

//likes for stage contestants 

export const getUserStageLikerEntry = async (req, res) => {
  try {
    const {  stage_id, liker_id, } = req.query;

    if (
      !mongoose.Types.ObjectId.isValid(liker_id) ||
      !mongoose.Types.ObjectId.isValid(stage_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid user_id or stage_id",
      });
    }

    const likes = await stagePostLikeModel.find({
      liker_id: liker_id,
      stage_id: stage_id,
    })
      .select("post_id")
      .lean();

    const likedPostIds = likes.map(
      (like) => like.post_id.toString()
    );

    return res.status(200).json(
      likedPostIds
    );

  } catch (error) {
    console.error("getUserStageLikes error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stage likes",
    });
  }
};

export const toggleStagePostLike = async (req, res) => {
  const { liker_id, stage_id, post_id } = req.query;
  const session = await mongoose.startSession();
  try {
    if (
      !mongoose.Types.ObjectId.isValid(liker_id) ||
      !mongoose.Types.ObjectId.isValid(stage_id) ||
      !mongoose.Types.ObjectId.isValid(post_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid IDs",
      });
    }

    let result;

    await session.withTransaction(async () => {

      // CHECK THAT THE CONTESTANT EXISTS IN THIS STAGE
      const stage = await stageModel.findOne({
        _id: stage_id,
        "contestants._id": post_id,
      }).session(session);

      if (!stage) {
        const error = new Error("Contestant not found in this stage");
        error.status = 404;
        throw error;
      }

      // CHECK IF THE USER ALREADY LIKED THIS POST
      const existingLike = await stagePostLikeModel.findOneAndDelete({
        liker_id,
        stage_id,
        post_id,
      }).session(session);

      let isLiked;
      let increment;

      if (existingLike) {
        // ALREADY LIKED → REMOVE LIKE
        isLiked = false;
        increment = -1;
      } else {
        // NOT LIKED → CREATE LIKE
        await stagePostLikeModel.create(
          [{
            liker_id,
            stage_id,
            post_id,
          }],
          { session }
        );

        isLiked = true;
        increment = 1;
      }

      // UPDATE THE MATCHING CONTESTANT'S LIKE COUNT
      await stageModel.updateOne(
        {
          _id: stage_id,
          "contestants._id": post_id,
        },
        {
          $inc: {
            "contestants.$.likeCount": increment,
          },
        },
        { session }
      );

      // GET UPDATED LIKE COUNT
      // const updatedStage = await stageModel.findOne(
      //   {
      //     _id: stage_id,
      //     "contestants._id": post_id,
      //   },
      //   {
      //     contestants: {
      //       $elemMatch: { _id: post_id },
      //     },
      //   }
      // ).session(session);

      result = {
        isLiked,
      };
    });

    return res.status(200).json(
         result
    );

  } catch (error) {
    console.error("toggleStagePostLike error:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Failed to toggle like",
    });

  } finally {
    await session.endSession();
  }
};

// stage contestants votes

export const getStageVoterEntry = async (req, res) => {
  try {
    const { stage_id, voter_id } = req.query;
    const voterEntry = await StagePostVoteModel.findOne({
      stage_id,
      voter_id,
    });

    return res.status(200).json(
       voterEntry
    );

  } catch (error) {
    console.error("Get stage voter entry error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve stage voter entry.",
    });
  }
};



export const toggleStagePostVote = async (req, res) => {
  try {
    const { stage_id, post_id } = req.query;
    const voter_id = req.user._id;

    if (!stage_id || !post_id) {
      return res.status(400).json({
        success: false,
        message: "stage_id and post_id are required.",
      });
    }

    const voterEntry = await StagePostVoteModel.findOne({
      stage_id,
      voter_id,
    });

    // CASE 1: First vote
    if (!voterEntry) {
      const newVote = await StagePostVoteModel.create({
        stage_id,
        post_id,
        voter_id,
      });

      await stageModel.updateOne(
        { _id: stage_id, "contestants._id": post_id },
        { $inc: { "contestants.$.voteCount": 1 } }
      );

      return res.status(201).json(newVote);
    }

    // CASE 2: Remove existing vote
    if (voterEntry.post_id.toString() === post_id.toString()) {
      await StagePostVoteModel.deleteOne({
        _id: voterEntry._id,
      });

      await stageModel.updateOne(
        { _id: stage_id, "contestants._id": post_id },
        { $inc: { "contestants.$.voteCount": -1 } }
      );
      return res.status(200).json(null);
    }

    // CASE 3: Change vote
    const previousPostId = voterEntry.post_id;

    const updatedVote = await StagePostVoteModel.findByIdAndUpdate(
      voterEntry._id,
      {
        $set: {
          post_id,
          createdAt: new Date(),
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    // Decrement previous contestant
    await stageModel.updateOne(
      { _id: stage_id, "contestants._id": previousPostId },
      { $inc: { "contestants.$.voteCount": -1 } }
    );

    // Increment new contestant
    await stageModel.updateOne(
      { _id: stage_id, "contestants._id": post_id },
      { $inc: { "contestants.$.voteCount": 1 } }
    );

    return res.status(200).json(updatedVote);

  } catch (error) {
    console.error("Toggle stage post vote error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to process vote.",
    });
  }
};

// feed stage contestant 

export const getStageFeeds = async (req, res) => {
  try {
    const { stage_id, post_id } = req.query;
    const {
      page = 1,
      limit = 15,
    } = req.body;

    if (
      !mongoose.Types.ObjectId.isValid(stage_id) ||
      !mongoose.Types.ObjectId.isValid(post_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid stage_id or post_id",
      });
    }

    const result = await feedByPostId(
      post_id,
      {
        page,
        limit,
      }
    );

    return res.status(200).json({
      success: true,
      ...result,
    });

  } catch (error) {
    console.error("getStageFeeds error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to retrieve contestant feeds",
    });
  }
};


export const createStageFeed = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { stage_id, post_id } = req.query;
    const { feeder_id, feedContent } = req.body;

    // -----------------------------
    // VALIDATE IDS
    // -----------------------------

    if (
      !mongoose.Types.ObjectId.isValid(stage_id) ||
      !mongoose.Types.ObjectId.isValid(post_id) ||
      !mongoose.Types.ObjectId.isValid(feeder_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid stage_id, post_id, or feeder_id",
      });
    }

    // -----------------------------
    // VALIDATE CONTENT
    // -----------------------------

    if (
      typeof feedContent !== "string" ||
      !feedContent.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Feed content is required",
      });
    }

    if (feedContent.trim().length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Feed content cannot exceed 2000 characters",
      });
    }

    // -----------------------------
    // CREATE FEED + INCREMENT COUNT
    // -----------------------------

    let newFeed;

    await session.withTransaction(async () => {
      // Ensure the contestant exists in this stage
      const updatedStage = await stageModel.findOneAndUpdate(
        {
          _id: stage_id,
          "contestants._id": post_id,
        },
        {
          $inc: {
            "contestants.$.feedCount": 1,
          },
        },
        {
          new: true,
          session,
          projection: {
            "contestants._id": 1,
          },
        }
      );

      if (!updatedStage) {
        throw new Error("Contestant not found in this stage");
      }

      const [createdFeed] = await StageFeedModel.create(
        [
          {
            stage_id,
            post_id,
            feeder_id,
            content: feedContent.trim(),
          },
        ],
        { session }
      );

      newFeed = createdFeed;
    });

    await redis.incr(`feed:post:${post_id}:version`);

    return res.status(201).json(newFeed);

  } catch (error) {
    console.error("createStageFeed error:", error);

    return res.status(
      error.message === "Contestant not found in this stage" ? 404 : 500
    ).json({
      success: false,
      message: error.message || "Failed to create feed",
    });

  } finally {
    await session.endSession();
  }
};





export const deleteStageFeed = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { stage_id, post_id, feed_id } = req.query;
    const { feeder_id } = req.body;
   console.log(stage_id, post_id, feed_id)
    // -----------------------------
    // VALIDATE IDS
    // -----------------------------

    if (
      !mongoose.Types.ObjectId.isValid(stage_id) ||
      !mongoose.Types.ObjectId.isValid(post_id) ||
      !mongoose.Types.ObjectId.isValid(feed_id) ||
      !mongoose.Types.ObjectId.isValid(feeder_id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid stage_id, post_id, feed_id, or feeder_id",
      });
    }

    // -----------------------------
    // DELETE FEED + DECREMENT COUNT
    // -----------------------------

    let deletedFeed;

    await session.withTransaction(async () => {

      // Find and delete the feed belonging to this feeder
      deletedFeed = await StageFeedModel.findOneAndDelete(
        {
          _id: feed_id,
          stage_id,
          post_id,
          feeder_id,
        },
        { session }
      );

      if (!deletedFeed) {
        throw new Error("Feed not found or unauthorized");
      }

      // Decrement contestant feed count
      const updatedStage = await stageModel.findOneAndUpdate(
        {
          _id: stage_id,
          "contestants._id": post_id,
        },
        {
          $inc: {
            "contestants.$.feedCount": -1,
          },
        },
        {
          new: true,
          session,
          projection: {
            "contestants._id": 1,
          },
        }
      );

      if (!updatedStage) {
        throw new Error("Contestant not found in this stage");
      }
    });

    // -----------------------------
    // INVALIDATE FEED CACHE
    // -----------------------------
    await redis.incr(`feed:post:${post_id}:version`);
    return res.status(200).json( deletedFeed );
  } catch (error) {
    console.error("deleteStageFeed error:", error);

    return res.status(
      error.message === "Feed not found or unauthorized" ||
      error.message === "Contestant not found in this stage"
        ? 404
        : 500
    ).json({
      success: false,
      message: error.message || "Failed to delete feed",
    });

  } finally {
    await session.endSession();
  }
};






export const votePost = async(req,res)=>{
    const post_id =  req.params.id
    const owner_id = req.body.owner_id
    const voter_id = req.body.voter_id
    const voter_name = req.body.voter_name

    const vote = {
       voter_id : req.body.voter_id
    }
    const talent = await talentModel.findById(req.body.room_id)
    const talentPost = await talentPostDataModel.findOne(
      {post_id:post_id}
      )
    if(!talentPost || (!talent.contestants.find(c => c._id.toString() === post_id))
    ) { 
        await generateTalentStage(  
            talent.name, 
            talent.region, 
            true
        );
        return res.json("expired")
    }
    const stage = await generateTalentStage(
        talent.name,
        talent.region, 
        )
    const post_owner_name =  stage.contestants.find(c => c._id == post_id).name || 
                             stage.queue.find(c => c._id == post_id).name 
    const voter = talent.voters.find(v => 
                                    v.voter_id == voter_id
                                    )

    if(!voter){
        talent.voters.push({
                  voter_id : req.body.voter_id,
                  post_id : post_id,
                  name : post_owner_name,
                  createdAt: new Date()
        })
        talentPost.votes.push(vote)
        await talent.save()
        await talentPost.save()
       
    }else{   
        talent.voters = talent.voters.filter(v => v.voter_id !== voter_id)
        if(voter.post_id !== post_id){
            talent.voters.push({
            voter_id : voter_id,
            post_id : post_id,
            name : post_owner_name,
            createdAt:new Date()
            })
            talentPost.votes.push(vote)   
            await talentPostDataModel.findOneAndUpdate(
                  {post_id:voter.post_id},
                  { $pull: { votes: vote } },
                  { new: true } 
                );


             let contestant = null
             let contestantPost = talent.contestants.find(c => c._id == voter.post_id) 
             if(contestantPost){
              let index = talent.contestants.findIndex(c => c._id == voter.post_id) 
              let contestant = talent.contestants[index]
              contestant.votes -- ;
              talent.contestants[index] = contestant   
             }else{
              contestantPost = talent.queue.find(c => c._id == voter.post_id) 
                  if(contestantPost){
                    let index = talent.queue.findIndex(c => c._id == voter.post_id) 
                    let contestant = talent.queue[index]
                    contestant.votes --;
                    talent.queue[index]=contestant   
                  }else{
                    contestantPost = talent.eliminations.find(c => c._id == voter.post_id) 
                    if(contestantPost){
                      let index = talent.eliminations.findIndex(c => c._id == voter.post_id) 
                      let contestant = talent.eliminations[index]
                      contestant.votes --;
                      talent.eliminations[index]=contestant   
                    }
                  }
             }
            
        }else{
            talentPost.votes = talentPost.votes.filter(v => v.voter_id !== voter_id )
            }
    }

    if(!voter || (voter.post_id !== post_id)) {
        await emitVotesNotification( 
            req.body.owner_id,
            null,
            "competition",
            "vote_received",
            {
            stage_id: talent._id,
            stageName: talent.name,
            stageRegion:talent.region,
            total_votes: 1,
            recent_voters: [
              {
                voter_id,
                voter_name
              }
            ],
            contestant_id : req.body.owner_id 
            }
         )
    }
    await talent.save()
    await talentPost.save()
    const talentRoom = await talentModel.findByIdAndUpdate(
        req.body.room_id,
        {
            $set: {
              "contestants.$[item].votes":talentPost.votes.length,
              "contestants.$[item].likes":talentPost.likes.length,
            }
          },
          {
            arrayFilters: [{ "item.user_id": owner_id }],
            new: true 
          }
    )
    talentRoom.contestants.sort((a, b) => {
        if(a.votes !== b.votes){
           return b.votes - a.votes   
        }else {
           return b.likes - a.likes
        }   
    })
    await talentRoom.save()
    const structuredTalent =
    await generateTalentStage(
      talent.name,
      talent.region, 
      true
    );
    return res.json(talentPost)
}




export const flagPost = async(req,res)=>{
    const post_id =  req.params.id
    const owner_id = req.body.owner_id
    const flag = {
       flagger_id : req.body.flagger_id
    }
    const talentPost = await talentPostDataModel.findOne(
        {post_id:post_id}
        )
    if(! talentPost) { 
        return res.json("expired")
    }
    let updateQuery;
    const userFlagged = talentPost.flags.find(flag => flag.flagger_id == req.body.flagger_id);
    if (userFlagged) {
        updateQuery = { $pull: { flags: flag } };
      } else {
        updateQuery = { $addToSet: { flags: flag } }; // $addToSet ensures unique entries
      }
    const updatedPost = await talentPostDataModel.findOneAndUpdate(
        {post_id:post_id},
         updateQuery,
        { new: true } 
      );
    const talent = await talentModel.findById(talentPost.room_id)
    if(updatedPost.flags.length >= 7)  {
         if(updatedPost.likes.length < updatedPost.flags.length * 10 )
         {
            talent.contestants = talent.contestants.filter(contestant => contestant.user_id !== owner_id)
            talent.eliminations.push({user_id:owner_id})
            let userQueue = null  ;
            if(talent.queue.length > 0) 
                userQueue = talent.queue.shift()
            userQueue && talent.contestants.push(userQueue)
            await talent.save()
            // await talentPostDataModel.findOneAndDelete({post_id:post_id})
         }
    }
    return res.json(updatedPost)
}


// comments , add , delete .... 

export const addComment = async(req,res)=> {
    const post_id = req.params.id.toString()
    const commentData={
          _id :new mongoose.Types.ObjectId(),
          commenter_id : req.body.commenter_id,
          profile_img:req.body.profile_img,
          name:req.body.name,
          comment:req.body.comment
        }
    let postData = await talentPostDataModel.findOne({post_id:post_id})
    postData.comments.push(commentData)
    await postData.save()
    res.json(postData).status(200)
    }   

export const  deleteComment  = async(req,res)=> {
    console.log(req.body.comment_id)
    const post_id = req.params.id;
    const comment_id = req.body.comment_id
    let post = await talentPostDataModel.findOne(
        {post_id : post_id}
    )
    post.comments = post.comments.filter(el => el._id.toString() !== comment_id.toString())
    await post.save()
    return res.json(post).status(200)   
    }
