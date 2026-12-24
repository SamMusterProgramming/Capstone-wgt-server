
import journalModel from "../models/journalSchema.js";

const createJournalEntry = async ({
  authorId,
  type,
  category = null,
  text = "",
  media = [],
  target = null,
  targetModel = null,
  postId = null,
  visibility = "friends",
}) => {
  return await journalModel.create({
    authorId,
    type,
    category,
    text,
    media,
    target,
    targetModel,
    postId,
    visibility,
  });
};

export default createJournalEntry;
