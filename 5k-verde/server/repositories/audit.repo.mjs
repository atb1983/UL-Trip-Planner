import { FiveKVerdeAuditLog } from '../models/FiveKVerdeAuditLog.mjs';

export function createAuditRepo(Model = FiveKVerdeAuditLog) {
  return {
    createLog(entry) {
      return Model.create(entry);
    },
    listRecent(limit = 50) {
      const bounded = Math.max(1, Math.min(100, Number(limit) || 50));
      return Model.find({}).sort({ createdAt: -1 }).limit(bounded).lean();
    },
  };
}

export const auditRepo = createAuditRepo();
