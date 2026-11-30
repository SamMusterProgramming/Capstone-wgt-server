
import express from 'express';
import talentModel from '../models/talent.js';
import friendModel from '../models/friends.js';
import notificationModel from '../models/notifications.js';
import { protect } from '../middleware/jwtProtect.js';
import {
   addUserPerformance, createTalentStage, deleteContestantFromEliminations, deleteContestantFromQueue, 
   deleteUserPerformanceQueue, 
   deleteUserPerformanceStage, 
   getAllStages, getEliminatedUserBackToQueue, getFavouriteStages, getHotStages, getStageById, getStagesByRegion, getTrendingStages, getUserContestantInStage, 
   joinStageOrQueueFirstPerformance, resignContestantFromStage, 
   toggleFavouriteStage
  } from '../controllers/talentController.js';
import {  createStageFeed, deleteStageFeed, flagPost, getPostById, getStageFeeds, getStageVoterEntry, getUserStageLikerEntry, LikePost, 
  toggleStagePostLike, toggleStagePostVote } from '../controllers/postController.js';

const route = express.Router();

// create talent stage , process edition , elimination 
route.post('/creates',protect,createTalentStage)
  
//get stages , stages of user 
route.get("/stages/region/:region", getStagesByRegion);
route.get('/stages',protect,getAllStages)  
route.get('/user/talent/:id',protect , getUserContestantInStage)
route.get('/hotStages/:id', protect, getHotStages)
route.get('/trendingStages/:countryCode', protect, getTrendingStages)
route.get('/stage/:id', protect, getStageById)


//favouriteStages
route.get("/favouriteStages/:id", protect,getFavouriteStages);
route.post('/favourite/:id',protect ,toggleFavouriteStage)

// user performances , add , update , delete , resign 
// route.post('/uploads/:id', protect, joinStageOrQueueFirstPerformance);
route.post('/joinStage/:id', protect, joinStageOrQueueFirstPerformance);

route.patch('/back/queue/:id',protect, getEliminatedUserBackToQueue)
route.patch('/update/:id',protect,addUserPerformance)
route.patch('/delete/performance/stage/:id',protect,deleteUserPerformanceStage)
route.patch('/delete/performance/queue/:id',protect,deleteUserPerformanceQueue)
route.patch('/delete/contestant/stage/:id',protect,resignContestantFromStage)
route.patch('/delete/contestant/queue/:id',protect, deleteContestantFromQueue)
route.patch('/delete/contestant/Elimination/:id',protect,deleteContestantFromEliminations)

//conestant post , like , vote 
route.get('/post/:id',protect,getPostById)
// route.post('/likes/:id',protect,LikePost)

route.get('/like/entry/',protect,getUserStageLikerEntry)
route.post('/likes/',protect,toggleStagePostLike)

route.get('/votes/entry/',protect,getStageVoterEntry)
route.post('/votes/',protect,toggleStagePostVote )

route.post("/feeds/",protect, getStageFeeds);
route.post("/feed/create/", protect, createStageFeed);
route.post("/feed/delete/", protect, deleteStageFeed);


route.post('/flags/:id',protect,flagPost)



//************************* handle contestant participation and performances  */



   route.patch('/elimination/:id',protect, async(req,res)=>{
    const room_id = req.params.id;
    const talentRoom = await talentModel.findById(room_id)
    
    let edition = talentRoom.editions.find(e=> e.status === "open")
    if(edition.round < 4 && (talent.contestants.length < 22 || talent.queue.length <  6 ))
            return res.json(talent)

    let eliminatedContestants=[]

    if(edition.round < 4 ){
    eliminatedContestants = talentRoom.contestants.splice(-6)
    talentRoom.eliminations.push(...eliminatedContestants)
    const queuedContestants = talentRoom.queue.splice(0,6)
    talentRoom.contestants.push(...queuedContestants)
    }
    if(edition.round == 4 ){
      eliminatedContestants = talentRoom.contestants.splice(-8)
      talentRoom.eliminations.push(...eliminatedContestants)
    }
    if(edition.round == 5 ){
      eliminatedContestants = talentRoom.contestants.splice(-4)
      talentRoom.eliminations.push(...eliminatedContestants)
    }

    if(edition.round == 6 ){
      eliminatedContestants = talentRoom.contestants.splice(-2)
      talentRoom.eliminations.push(...eliminatedContestants)
    }

    if(edition.round == 7 ){
      eliminatedContestants = talentRoom.contestants.splice(-1)
      talentRoom.eliminations.push(...eliminatedContestants)
    }

    if(edition.round !== 7 ) {
      edIndex = talentRoom.editions.findIndex( e => e.status === "open")
      edition.round = edition.round + 1 
      talentRoom.editions[edIndex] = edition
        };

    eliminatedContestants.forEach(async(el)=> {
          // await talentPostDataModel.findByIdAndDelete(el._id)
          talentRoom.voters =  talentRoom.voters.filter(v=>v.post_id !== el._id)
          let   message = "you have been eliminated from  talent show"     
          const notification = {
              receiver_id:el.user_id,   
              type:"talent",
              isRead:false,
              message:message , 
              content: {  
                  sender_id:el.user_id,
                  talentRoom_id:room_id,
                  talentName:talentRoom.name,
                  name:el.name,
                  profile_img:el.profile_img,
                  region:talentRoom.region,   
              }
            
          }   
          await notificationModel(notification).save()
          
    } )

    queuedContestants.forEach(async(el)=> {
      let   message = "you have been posted in a Talent Show , you can start tracking progress"     
      const notification = {
          receiver_id:el.user_id,
          type:"talent",
          isRead:false,
          message:message , 
          content: {  
              sender_id:el.user_id,
              talentRoom_id:room_id,
              talentName:talentRoom.name,
              name:el.name,
              profile_img:el.profile_img,
              region:talentRoom.region,   
          }
      }
      await notificationModel(notification).save()
      const friend = await friendModel.findOne({user_id:el.user_id})
    
      if(friend)
            friend.friends.forEach(async(friend) =>{
              let   message = "has participated in a talent show"     
              const notification = {
                  receiver_id:friend.user_id,
                  type:"talent",
                  isRead:false,
                  message:message , 
                  content: {  
                      sender_id:el.user_id,
                      talentRoom_id:room_id,
                      talentName:talentRoom.name,
                      region:talentRoom.region, 
                      profile_img:el.profile_img,
                      name:el.name,
                      email:el.email,  
                  }
                
              }
              await notificationModel(notification).save()
              
      })
    })
    await talentRoom.save()
    res.json(talentRoom).status(201)   
   })






export default route; 