/**
 * Trip persistence use case for PR-R2.3.
 * The route validates/authenticates; this service owns the Mongo write.
 */

export function createTripsService({ getDb }) {
  if (typeof getDb !== 'function') throw new Error('createTripsService requires getDb().');

  return {
    async save({ user, payload }) {
      if (!user || !user._id) {
        throw Object.assign(new Error('Authentication required.'), { status: 401 });
      }
      const db = getDb();
      if (!db) {
        throw Object.assign(new Error('Database is temporarily unavailable.'), { status: 503 });
      }
      const result = await db.collection('trips').insertOne({
        ...payload,
        userId: user._id.toString(),
      });
      return { success: true, insertedId: result.insertedId };
    },
  };
}
