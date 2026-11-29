import mongoose from "mongoose";

const FeedLikeSchema = new mongoose.Schema(
  {
    feed_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "StageFeed",
      required: true,
      index: true,
    },

    liker_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "users",
      required: true,
      index: true,
    },

    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

FeedLikeSchema.index(
  {
    feed_id: 1,
    liker_id: 1,
  },
  { unique: true }
);

const FeedLikeModel = mongoose.model(
  "FeedLike",
  FeedLikeSchema
);

export default FeedLikeModel;