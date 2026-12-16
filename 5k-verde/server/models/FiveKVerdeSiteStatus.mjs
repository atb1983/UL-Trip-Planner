import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'event_status' },
  state: { type: String, enum: ['normal', 'ongoing', 'cancelled'], default: 'normal' },
  message: { type: String, default: '', trim: true, maxlength: 500 },
  updatedByRunnerId: { type: String, default: '' },
}, { timestamps: true });

schema.index({ key: 1, courseSlug: 1 }, { unique: true });

export const FiveKVerdeSiteStatus = mongoose.models.FiveKVerdeSiteStatus || mongoose.model('FiveKVerdeSiteStatus', schema, 'fivek_verde_site_status');
