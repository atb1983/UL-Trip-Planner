import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  count: { type: Number, default: 0 },
  resetAt: { type: Date, required: true },
}, { versionKey: false });

schema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const FiveKVerdeRateLimit = mongoose.models.FiveKVerdeRateLimit || mongoose.model('FiveKVerdeRateLimit', schema, 'fivek_verde_rate_limits');
