import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  courseSlug: { type: String, required: true, trim: true, index: true },
  eventDate: { type: String, required: true, trim: true }, // YYYY-MM-DD
  editionNumber: { type: Number, default: null },
  state: { type: String, enum: ['normal', 'warning', 'cancelled'], default: 'normal' },
  message: { type: String, default: '', trim: true, maxlength: 500 },
  updatedByRunnerId: { type: String, default: '' },
}, { timestamps: true });

schema.index({ courseSlug: 1, eventDate: 1 }, { unique: true });

export const FiveKVerdeEventStatus = mongoose.models.FiveKVerdeEventStatus
  || mongoose.model('FiveKVerdeEventStatus', schema, 'fivek_verde_event_statuses');
