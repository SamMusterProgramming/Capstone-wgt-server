
import dotenv from 'dotenv';
import express from 'express';
import { addArenaPostComments, addPerformanceToArena, addPostView, createArena,
         deleteArena, deleteArenaPostComment, deletePostFromArena, getArenaById, getArenaByProfile,
         getArenaByUser, getArenaPostComments, getFilteredGlobalSpotlightPerformances, getFilteredLocalSpotlightPerformances, getFilteredRegionalSpotlightPerformances, getGlobalSpotlightPerformances,
         getLocalArenas, getLocalSpotlightPerformances, getPostsArena, getRegionalSpotlightPerformances, 
         getSpotlightByUser, 
         getUserFollowedArenas, 
         isUserFiredPost, isUserFollowingArena, isUserStarredArena, toggleArenaFollower, 
         toggleArenaStar,  toggleFirePost,  updateArena } from '../controllers/arenaController.js';
import { protect } from '../middleware/jwtProtect.js';


dotenv.config();
const route = express.Router();
// arena , star 
route.post("/create/:id", protect , createArena);
route.post("/update/:id", protect , updateArena);
route.post("/delete/:id", protect , deleteArena);
// pipeline , arenas , sportlight arenas , performances 
route.get('/user/:id' , protect , getArenaByUser)
route.post('/profile/:id' , protect , getArenaByProfile)
route.get('/local/arena/:id' , protect , getLocalArenas)

route.get('/global/spotlightPerformances' , protect , getGlobalSpotlightPerformances)
route.get('/regional/spotlightPerformances' , protect , getRegionalSpotlightPerformances)
route.get('/local/spotlightPerformances' , protect , getLocalSpotlightPerformances)

route.get(
    "/global/filteredSpotlightPerformances",
    getFilteredGlobalSpotlightPerformances
  );
route.get(
    "/regional/filteredSpotlightPerformances",
    getFilteredRegionalSpotlightPerformances
  );
  
route.get('/local/filteredSpotlightPerformances' , protect , getFilteredLocalSpotlightPerformances)

route.get("/following",protect, getUserFollowedArenas);
route.get("/arena",protect, getArenaById);
route.get("/spotlights/:id",protect, getSpotlightByUser);


//following, starring , comments
route.patch('/arena/star' , protect , toggleArenaStar)
route.get('/arena/isStarred' , protect , isUserStarredArena)
route.patch('/arena/follower' , protect , toggleArenaFollower)
route.get('/arena/isFollowing' , protect , isUserFollowingArena)
route.get('/post/comment/:id' , protect , getArenaPostComments)
route.post('/post/addComment/:id' , protect , addArenaPostComments)
route.patch('/post/deleteComment' , protect , deleteArenaPostComment)

//add to arena post  performances , delete 
route.post("/post/addPost/:id",protect, addPerformanceToArena);
route.get('/posts/:id' , protect , getPostsArena)
route.delete('/post/:id' , protect , deletePostFromArena)
// route.patch('/post/spotlight/:id' , protect , toggleSpotlight)
route.patch('/post/fire/' , protect , toggleFirePost)
route.patch('/post/isFired/' , protect , isUserFiredPost)

route.patch('/post/view/:id' , protect , addPostView)


export default route; 