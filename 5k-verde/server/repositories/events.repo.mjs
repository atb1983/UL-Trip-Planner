import { FiveKVerdeEvent } from '../models/FiveKVerdeEvent.mjs';

const DEFAULT_COURSE = 'ciudad-real-playa-park';
const normCourse = (v) => String(v || DEFAULT_COURSE).trim().toLowerCase() || DEFAULT_COURSE;
const scoped = (courseSlug, extra = {}) => (courseSlug ? { courseSlug: normCourse(courseSlug), ...extra } : { ...extra });

export function createEventsRepo(Model = FiveKVerdeEvent) {
  return {
    findLatestLean(courseSlug = '') {
      return Model.findOne(scoped(courseSlug)).sort({ date: -1, editionNumber: -1 }).lean();
    },
    countEvents(courseSlug = '') {
      return Model.countDocuments(scoped(courseSlug));
    },
    findAllTimeSeconds(courseSlug = '') {
      return Model.find(scoped(courseSlug), { 'finishers.timeSeconds': 1 }).lean();
    },
    listEventsLean(courseSlug = '') {
      return Model.find(scoped(courseSlug)).sort({ editionNumber: -1, date: -1 }).lean();
    },
    findByDateRange(start, end, courseSlug = '') {
      return Model.findOne(scoped(courseSlug, { date: { $gte: start, $lte: end } })).lean();
    },
    findByEditionNumber(editionNumber, courseSlug = '') {
      const q = { editionNumber };
      if (courseSlug) q.courseSlug = normCourse(courseSlug);
      return Model.findOne(q);
    },
    findByEditionNumberLean(editionNumber, courseSlug = '') {
      const q = { editionNumber };
      if (courseSlug) q.courseSlug = normCourse(courseSlug);
      return Model.findOne(q).lean();
    },
    findByDraftId(draftId) {
      return Model.findOne({ draftId });
    },
    findByFinisherUser(userId) {
      return Model.find(
        { 'finishers.user': userId },
        { editionNumber: 1, date: 1, courseSlug: 1, finishers: 1 }
      ).sort({ date: -1 }).lean();
    },
    async createEvent(data) {
      return Model.create(data);
    },
    findAllForRecalc(courseSlug = '') {
      return Model.find(scoped(courseSlug)).sort({ date: 1, editionNumber: 1 });
    },
    saveEvent(event) {
      return event.save();
    },
    deleteByEditionNumber(editionNumber, courseSlug = '') {
      const q = { editionNumber };
      if (courseSlug) q.courseSlug = normCourse(courseSlug);
      return Model.findOneAndDelete(q);
    },
  };
}

export const eventsRepo = createEventsRepo();
