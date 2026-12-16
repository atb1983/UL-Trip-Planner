import { FiveKVerdeNewsPost } from '../models/FiveKVerdeNewsPost.mjs';
import { FiveKVerdeSiteStatus } from '../models/FiveKVerdeSiteStatus.mjs';

export function createNewsRepo(PostModel = FiveKVerdeNewsPost, StatusModel = FiveKVerdeSiteStatus) {
  return {
    listPublished(limit = 30) {
      return PostModel.find({ published: true }).sort({ publishedAt: -1, createdAt: -1 }).limit(limit).lean();
    },
    createPost(data) {
      return PostModel.create(data);
    },
    deletePost(id) {
      return PostModel.findByIdAndDelete(id);
    },
    getStatus() {
      return StatusModel.findOne({ key: 'event_status' }).lean();
    },
    upsertStatus({ state, message, updatedByRunnerId }) {
      return StatusModel.findOneAndUpdate(
        { key: 'event_status' },
        { $set: { state, message: message || '', updatedByRunnerId: updatedByRunnerId || '' }, $setOnInsert: { key: 'event_status' } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      ).lean();
    },
  };
}

export const newsRepo = createNewsRepo();
