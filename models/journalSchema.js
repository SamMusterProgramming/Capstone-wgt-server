
import mongoose from "mongoose";

const journalSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    type: {
      type: String,
      required: true,
      enum: [
        "post",
        "stage_joined",
        "arena_created",
        "performance_added",
        "stage_completed",
        "competition_won",
        "achievement_earned",
      ],
    },

    // Identifies the activity context.
    category: {
      type: String,
      enum: ["arena", "stage"],
      default: null,
    },

    text: {
      type: String,
      default: "",
      trim: true,
    },

    media: [
      {
        type: {
          type: String,
          enum: ["image", "video"],
          required: true,
        },

        url: {
          type: String,
          required: true,
        },

        thumbnail: {
          type: String,
          default: null,
        },
      },
    ],

    target: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    targetModel: {
      type: String,
      enum: ["Arena", "Stage", "Performance"],
      default: null,
    },

    postId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },

    visibility: {
      type: String,
      enum: ["public", "friends", "private"],
      default: "friends",
    },

    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

journalSchema.index({
  authorId: 1,
  createdAt: -1,
  _id: -1,
});

const journalModel = mongoose.model("Journal", journalSchema);

export default journalModel;
