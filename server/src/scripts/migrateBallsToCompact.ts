import mongoose from 'mongoose';
import { loadServerDotenv } from '../config/loadEnv.js';
import { Ball } from '../models/Ball.js';
import { serializeBall, toCompactBallDoc } from '../services/matchSerializer.js';

loadServerDotenv();

async function migrateBallsToCompact(): Promise<void> {
  const execute = process.argv.includes('--execute');
  const mongoUri = process.env.MONGODB_URI?.trim();

  if (!mongoUri) {
    console.error('MONGODB_URI is required.');
    process.exit(1);
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });

  try {
    const legacyFilter = { v: { $ne: 2 }, scoreSnapshot: { $exists: true } };
    const totalCount = await Ball.countDocuments();
    const legacyCount = await Ball.countDocuments(legacyFilter);

    console.log(
      JSON.stringify({
        mode: execute ? 'execute' : 'dry-run',
        totalBalls: totalCount,
        legacyBallsToMigrate: legacyCount,
      }),
    );

    if (!execute || legacyCount === 0) {
      return;
    }

    let migrated = 0;
    const cursor = Ball.find(legacyFilter).sort({ seq: 1 }).lean().cursor({ batchSize: 200 });

    for await (const rawDoc of cursor) {
      const canonical = serializeBall(rawDoc);
      const compact = toCompactBallDoc(
        canonical,
        rawDoc.createdAt instanceof Date ? rawDoc.createdAt : new Date(canonical.createdAt),
      );

      // Verify lossless round-trip before writing
      const roundTrip = serializeBall(compact);
      if (
        roundTrip.seq !== canonical.seq ||
        roundTrip.battingRuns !== canonical.battingRuns ||
        roundTrip.extras !== canonical.extras ||
        roundTrip.scoreSnapshot.runs !== canonical.scoreSnapshot.runs ||
        roundTrip.scoreSnapshot.legalBalls !== canonical.scoreSnapshot.legalBalls
      ) {
        throw new Error(`Round-trip verification failed for seq=${canonical.seq}`);
      }

      await Ball.collection.replaceOne(
        { _id: rawDoc._id, v: { $ne: 2 } },
        { _id: rawDoc._id, ...compact },
      );
      migrated += 1;
    }

    const postTotal = await Ball.countDocuments();
    const postLegacy = await Ball.countDocuments(legacyFilter);
    console.log(
      JSON.stringify({
        migrated,
        postTotalBalls: postTotal,
        remainingLegacyBalls: postLegacy,
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}

migrateBallsToCompact().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
