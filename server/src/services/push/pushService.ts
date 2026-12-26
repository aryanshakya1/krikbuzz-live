import { Types } from 'mongoose';
import { sendNotification, type SendResult } from 'web-push';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { Match } from '../../models/Match.js';
import { PushSubscription } from '../../models/PushSubscription.js';
import { logger } from '../../utils/logger.js';
import type { CommittedBallEvent } from '../../simulator/matchSimulator.js';
import { validatePushEndpointUrl, validatePushKeys } from './pushEndpointValidator.js';

export interface WicketPushPayload {
  type: 'wicket';
  eventId: string;
  matchId: string;
  cycle: number;
  seq: number;
  title: string;
  body: string;
  url: string;
}

export interface SubscribeInput {
  userId: string;
  matchId: string;
  subscription: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
}

export type PushSendFn = (
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
  payload: string,
  options: {
    TTL: number;
    timeout: number;
    vapidDetails: {
      subject: string;
      publicKey: string;
      privateKey: string;
    };
  },
) => Promise<SendResult>;

const MAX_DEDUP_EVENT_IDS = 500;

let subscriptionWriteTail: Promise<void> = Promise.resolve();

async function withSubscriptionWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = subscriptionWriteTail;
  let release!: () => void;
  subscriptionWriteTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function redactEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return 'unknown-host';
  }
}

export function getPublicPushConfig(): { enabled: boolean; publicKey: string | null } {
  if (!env.PUSH_ENABLED || !env.VAPID_PUBLIC_KEY) {
    return { enabled: false, publicKey: null };
  }
  return {
    enabled: true,
    publicKey: env.VAPID_PUBLIC_KEY,
  };
}

export async function getUserPushStatus(params: {
  userId: string;
  matchId: string;
  endpoint?: string;
}): Promise<{
  subscribed: boolean;
  endpointRegisteredForUser: boolean;
  subscriptionCount: number;
}> {
  const userObjectId = new Types.ObjectId(params.userId);
  const subs = await PushSubscription.find({ userId: userObjectId, matchId: params.matchId })
    .select('endpoint')
    .lean();

  const endpointRegisteredForUser = params.endpoint
    ? subs.some((s) => s.endpoint === params.endpoint)
    : subs.length > 0;

  return {
    subscribed: subs.length > 0,
    endpointRegisteredForUser,
    subscriptionCount: subs.length,
  };
}

export async function subscribeUserToPush(input: SubscribeInput): Promise<{
  subscribed: true;
  matchId: string;
}> {
  if (!env.PUSH_ENABLED) {
    throw new HttpError(503, 'Web Push notifications are currently disabled');
  }

  const matchExists = await Match.exists({ matchId: input.matchId });
  if (!matchExists) {
    throw new HttpError(404, `Match "${input.matchId}" not found`);
  }

  const endpointCheck = validatePushEndpointUrl(input.subscription.endpoint);
  if (!endpointCheck.valid) {
    throw new HttpError(400, endpointCheck.reason);
  }

  if (!validatePushKeys(input.subscription.keys)) {
    throw new HttpError(400, 'Invalid Web Push subscription encryption keys');
  }

  const userObjectId = new Types.ObjectId(input.userId);
  const endpoint = endpointCheck.normalizedEndpoint;
  const expirationTime =
    typeof input.subscription.expirationTime === 'number'
      ? input.subscription.expirationTime
      : null;

  return withSubscriptionWriteLock(async () => {
    const existing = await PushSubscription.findOne({ endpoint }).select('userId').lean();
    if (existing) {
      if (existing.userId.toString() !== input.userId) {
        throw new HttpError(
          409,
          'This browser push subscription is already registered to another account. Unsubscribe or sign out there first.',
        );
      }

      await PushSubscription.updateOne(
        { _id: existing._id, userId: userObjectId },
        {
          $set: {
            matchId: input.matchId,
            keys: {
              p256dh: input.subscription.keys.p256dh.trim(),
              auth: input.subscription.keys.auth.trim(),
            },
            expirationTime,
          },
        },
      );
      return { subscribed: true, matchId: input.matchId };
    }

    const [userCount, totalCount] = await Promise.all([
      PushSubscription.countDocuments({ userId: userObjectId }),
      PushSubscription.countDocuments({}),
    ]);

    if (userCount >= env.PUSH_MAX_SUBSCRIPTIONS_PER_USER) {
      throw new HttpError(
        409,
        `Maximum push subscriptions per user (${env.PUSH_MAX_SUBSCRIPTIONS_PER_USER}) reached`,
      );
    }

    if (totalCount >= env.PUSH_MAX_TOTAL_SUBSCRIPTIONS) {
      throw new HttpError(503, 'Push subscription capacity reached; please try again later');
    }

    try {
      await PushSubscription.create({
        userId: userObjectId,
        matchId: input.matchId,
        endpoint,
        keys: {
          p256dh: input.subscription.keys.p256dh.trim(),
          auth: input.subscription.keys.auth.trim(),
        },
        expirationTime,
      });
      return { subscribed: true, matchId: input.matchId };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        const concurrent = await PushSubscription.findOne({ endpoint }).select('userId').lean();
        if (concurrent && concurrent.userId.toString() === input.userId) {
          return { subscribed: true, matchId: input.matchId };
        }
        throw new HttpError(
          409,
          'This browser push subscription is already registered to another account.',
        );
      }
      throw error;
    }
  });
}

export async function unsubscribeUserFromPush(params: {
  userId: string;
  endpoint: string;
}): Promise<{ removed: boolean }> {
  const endpointCheck = validatePushEndpointUrl(params.endpoint);
  if (!endpointCheck.valid) {
    throw new HttpError(400, endpointCheck.reason);
  }

  const res = await PushSubscription.deleteOne({
    userId: new Types.ObjectId(params.userId),
    endpoint: endpointCheck.normalizedEndpoint,
  });

  return { removed: res.deletedCount > 0 };
}

export function buildWicketPushPayload(event: CommittedBallEvent): WicketPushPayload | null {
  if (!event.wicket?.isWicket) {
    return null;
  }

  const eventId = `wicket:${event.matchId}:${event.cycle}:${event.seq}`;
  const dismissedName = event.wicket.playerOut || event.batter;
  const inningsData = event.match?.inningsStats.find((inn) => inn.innings === event.innings);
  const batterStat = inningsData?.batters.find((b) => b.name === dismissedName);
  const battingTeam = event.match
    ? event.match.teams[event.match.battingTeam]
    : null;

  const batterPart = batterStat
    ? `${dismissedName} dismissed for ${batterStat.runs} (${batterStat.balls}).`
    : `${dismissedName} dismissed.`;

  const scorePart = battingTeam
    ? ` ${battingTeam.shortName} ${event.scoreSnapshot.runs}/${event.scoreSnapshot.wickets} (${event.scoreSnapshot.overs} ov).`
    : ` ${event.scoreSnapshot.runs}/${event.scoreSnapshot.wickets} (${event.scoreSnapshot.overs} ov).`;

  return {
    type: 'wicket',
    eventId,
    matchId: event.matchId,
    cycle: event.cycle,
    seq: event.seq,
    title: 'WICKET! — Krikbuzz Live',
    body: `${batterPart}${scorePart}`.trim(),
    url: '/',
  };
}

export class WicketPushDispatcher {
  private readonly queue: WicketPushPayload[] = [];
  private readonly seenEventIds = new Set<string>();
  private readonly seenOrder: string[] = [];
  private draining = false;
  private activeDrainPromise: Promise<void> | null = null;
  private stopped = false;

  private readonly enabledOverride?: boolean;
  private readonly maxQueueSize: number;
  private readonly concurrency: number;
  private readonly requestTimeoutMs: number;
  private readonly ttlSeconds: number;
  private readonly sendFn: PushSendFn;

  constructor(options?: {
    enabled?: boolean;
    maxQueueSize?: number;
    concurrency?: number;
    requestTimeoutMs?: number;
    ttlSeconds?: number;
    sendFn?: PushSendFn;
  }) {
    this.enabledOverride = options?.enabled;
    this.maxQueueSize = options?.maxQueueSize ?? env.PUSH_MAX_QUEUE_SIZE;
    this.concurrency = options?.concurrency ?? env.PUSH_DISPATCH_CONCURRENCY;
    this.requestTimeoutMs = options?.requestTimeoutMs ?? env.PUSH_REQUEST_TIMEOUT_MS;
    this.ttlSeconds = options?.ttlSeconds ?? env.PUSH_NOTIFICATION_TTL_SECONDS;
    this.sendFn =
      options?.sendFn ??
      ((sub, payload, opts) => sendNotification(sub, payload, opts));
  }

  private isEnabled(): boolean {
    return this.enabledOverride ?? env.PUSH_ENABLED;
  }

  public enqueue(event: CommittedBallEvent): boolean {
    if (this.stopped || !this.isEnabled()) {
      return false;
    }

    const payload = buildWicketPushPayload(event);
    if (!payload) {
      return false;
    }

    if (this.seenEventIds.has(payload.eventId)) {
      return false;
    }

    this.seenEventIds.add(payload.eventId);
    this.seenOrder.push(payload.eventId);
    if (this.seenOrder.length > MAX_DEDUP_EVENT_IDS) {
      const evicted = this.seenOrder.shift();
      if (evicted) this.seenEventIds.delete(evicted);
    }

    if (this.queue.length >= this.maxQueueSize) {
      // Drop oldest stale notification under overload rather than delaying live cricket.
      this.queue.shift();
      logger.warn('Wicket push queue saturated; dropping oldest notification task', {
        maxQueueSize: this.maxQueueSize,
      });
    }

    this.queue.push(payload);
    if (!this.draining) {
      this.activeDrainPromise = this.drain().finally(() => {
        this.activeDrainPromise = null;
      });
    }
    return true;
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public async waitForIdle(): Promise<void> {
    if (this.activeDrainPromise) {
      await this.activeDrainPromise;
    }
  }

  public async shutdown(maxWaitMs = 3000): Promise<void> {
    this.stopped = true;
    this.queue.length = 0;
    if (!this.activeDrainPromise) {
      return;
    }
    await Promise.race([
      this.activeDrainPromise,
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, maxWaitMs);
        timer.unref();
      }),
    ]);
  }

  private async drain(): Promise<void> {
    this.draining = true;
    try {
      while (!this.stopped && this.queue.length > 0) {
        const nextPayload = this.queue.shift();
        if (!nextPayload) continue;
        await this.dispatchPayload(nextPayload);
      }
    } finally {
      this.draining = false;
    }
  }

  private async dispatchPayload(payload: WicketPushPayload): Promise<void> {
    let subscriptions: Array<{
      _id: Types.ObjectId;
      endpoint: string;
      keys: { p256dh: string; auth: string };
    }>;

    try {
      subscriptions = await PushSubscription.find({ matchId: payload.matchId })
        .select('_id endpoint keys')
        .limit(env.PUSH_MAX_TOTAL_SUBSCRIPTIONS)
        .lean();
    } catch (error) {
      logger.error('Failed to query push subscriptions', {
        matchId: payload.matchId,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    if (subscriptions.length === 0) {
      return;
    }

    const serializedPayload = JSON.stringify(payload);
    const vapidDetails = {
      subject: env.VAPID_SUBJECT || 'mailto:maintainer@krikbuzz.example',
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    };

    for (let i = 0; i < subscriptions.length && !this.stopped; i += this.concurrency) {
      const batch = subscriptions.slice(i, i + this.concurrency);
      await Promise.allSettled(
        batch.map((sub) => this.sendToOne(sub, serializedPayload, vapidDetails)),
      );
    }
  }

  private async sendToOne(
    sub: { _id: Types.ObjectId; endpoint: string; keys: { p256dh: string; auth: string } },
    serializedPayload: string,
    vapidDetails: { subject: string; publicKey: string; privateKey: string },
  ): Promise<void> {
    const endpointCheck = validatePushEndpointUrl(sub.endpoint);
    if (!endpointCheck.valid) {
      await PushSubscription.deleteOne({ _id: sub._id, endpoint: sub.endpoint }).catch(() => undefined);
      return;
    }

    try {
      await this.sendFn(
        { endpoint: sub.endpoint, keys: sub.keys },
        serializedPayload,
        {
          TTL: this.ttlSeconds,
          timeout: this.requestTimeoutMs,
          vapidDetails,
        },
      );
      await PushSubscription.updateOne(
        { _id: sub._id, endpoint: sub.endpoint },
        { $set: { lastSuccessfulDeliveryAt: new Date() } },
      ).catch(() => undefined);
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'statusCode' in error
          ? Number((error as { statusCode?: number }).statusCode)
          : undefined;
      const host = redactEndpointHost(sub.endpoint);

      if (statusCode === 404 || statusCode === 410) {
        // Conditional delete ensures a refreshed subscription with a new endpoint is preserved.
        await PushSubscription.deleteOne({ _id: sub._id, endpoint: sub.endpoint }).catch(
          () => undefined,
        );
        logger.info('Removed expired push subscription', { host, statusCode });
      } else if (statusCode === 429) {
        logger.warn('Push service rate limited delivery; skipping retry', { host, statusCode });
      } else if (statusCode === 401 || statusCode === 403) {
        logger.error('Push service rejected VAPID authorization', { host, statusCode });
      } else {
        logger.warn('Push delivery failed', {
          host,
          statusCode: statusCode ?? 'network_error',
        });
      }
    }
  }
}

export const wicketPushDispatcher = new WicketPushDispatcher();
