import { FiveKVerdeEvent } from '../models/FiveKVerdeEvent.mjs';

export function createEventsRepo(Model = FiveKVerdeEvent) {
  return {
    findLatestLean() {
      return Model.findOne({}).sort({ date: -1, editionNumber: -1 }).lean();
    },
    countEvents() {
      return Model.countDocuments({});
    },
    findAllTimeSeconds() {
      return Model.find({}, { 'finishers.timeSeconds': 1 }).lean();
    },
    listEventsLean() {
      return Model.find({}).sort({ editionNumber: -1 }).lean();
    },
    findByDateRange(start, end) {
      return Model.findOne({ date: { $gte: start, $lte: end } }).lean();
    },
    findByEditionNumber(editionNumber) {
      return Model.findOne({ editionNumber });
    },
    findByEditionNumberLean(editionNumber) {
      return Model.findOne({ editionNumber }).lean();
    },
    findByDraftId(draftId) {
      return Model.findOne({ draftId });
    },
    findByFinisherUser(userId) {
      return Model.find(
        { 'finishers.user': userId },
        { editionNumber: 1, date: 1, finishers: 1 }
      ).sort({ date: -1 }).lean();
    },
    async createEvent(data) {
      return Model.create(data);
    },
    findAllForRecalc() {
      return Model.find({}).sort({ date: 1, editionNumber: 1 });
    },
    saveEvent(event) {
      return event.save();
    },
    deleteByEditionNumber(editionNumber) {
      return Model.findOneAndDelete({ editionNumber });
    },
  };
}

export const eventsRepo = createEventsRepo();
