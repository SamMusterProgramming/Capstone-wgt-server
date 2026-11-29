import mongoose from "mongoose";

const StageFeedSchema = new mongoose.Schema(
  {
    stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "stages",
      required: true,
      index: true,
    },

    post_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    feeder_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "users",
      required: true,
      index: true,
    },

    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },

    media: [
      {
        url: String,
        type: {
          type: String,
          enum: ["image", "video"],
        },
      },
    ],

    likesCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

StageFeedSchema.index({
  stage_id: 1,
  post_id: 1,
  createdAt: -1,
});

const StageFeedModel = mongoose.model(
  "StageFeed",
  StageFeedSchema
);

export default StageFeedModel;