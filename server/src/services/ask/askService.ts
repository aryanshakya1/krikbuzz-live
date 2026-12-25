import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { Match, type IMatch } from '../../models/Match.js';
import { aiService, type AiService } from '../ai/index.js';
import { normalizeChatText } from '../chat/chatFilter.js';
import { formatOvers } from '../cricketEngine.js';
import { MAX_ASK_QUESTION_LENGTH, type AskResponse } from './ask.types.js';
import { AskCache } from './askCache.js';
import { AskRateLimiter, UserDailyAskBudget } from './askRateLimiter.js';
import { renderGroundedAnswer } from './answerRenderer.js';
import {
  answerPlanSchema,
  getRefusalMessage,
  validateAnswerPlan,
} from './answerValidator.js';
import { buildFactBundle } from './factBuilder.js';
import {
  resolveDeterministicIntent,
  resolveIntentWithAiFallback,
  type IntentResolution,
} from './intentResolver.js';
import { executeWhitelistedTool } from './matchDataTools.js';

export class AskRateLimitError extends HttpError {
  public readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(429, message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type DeadlineRaceFactory = (remainingMs: number) => {
  promise: Promise<never>;
  cancel: () => void;
};

function defaultDeadlineRaceFactory(remainingMs: number): {
  promise: Promise<never>;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ASK_DEADLINE_EXCEEDED')), remainingMs);
  });
  return {
    promise,
    cancel: () => {
      if (timer) clearTimeout(timer);
    },
  };
}

async function raceWithDeadline<T>(
  promise: Promise<T>,
  deadlineAtMs: number,
  nowFn: () => number,
  deadlineFactory: DeadlineRaceFactory,
): Promise<T> {
  const remaining = deadlineAtMs - nowFn();
  if (remaining <= 0) {
    throw new Error('ASK_DEADLINE_EXCEEDED');
  }
  const deadline = deadlineFactory(remaining);
  try {
    return await Promise.race([promise, deadline.promise]);
  } finally {
    deadline.cancel();
  }
}

export class AskService {
  private ai: AiService;
  private readonly rateLimiter: AskRateLimiter;
  private readonly userDailyBudget: UserDailyAskBudget;
  private readonly cache: AskCache;
  private readonly overallDeadlineMs: number;
  private readonly nowFn: () => number;
  private readonly deadlineFactory: DeadlineRaceFactory;

  constructor(options?: {
    ai?: AiService;
    rateLimiter?: AskRateLimiter;
    userDailyBudget?: UserDailyAskBudget;
    cache?: AskCache;
    overallDeadlineMs?: number;
    nowFn?: () => number;
    deadlineFactory?: DeadlineRaceFactory;
  }) {
    this.ai = options?.ai ?? aiService;
    this.rateLimiter =
      options?.rateLimiter ??
      new AskRateLimiter({
        maxAttempts: env.ASK_RATE_LIMIT_MAX,
        windowMs: env.ASK_RATE_LIMIT_WINDOW_MS,
      });
    this.userDailyBudget =
      options?.userDailyBudget ??
      new UserDailyAskBudget({
        dailyLimit: env.ASK_USER_DAILY_LIMIT,
      });
    this.cache =
      options?.cache ??
      new AskCache({
        maxEntries: env.ASK_CACHE_MAX,
        ttlMs: env.ASK_CACHE_TTL_MS,
      });
    this.overallDeadlineMs = options?.overallDeadlineMs ?? env.ASK_OVERALL_DEADLINE_MS;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.deadlineFactory = options?.deadlineFactory ?? defaultDeadlineRaceFactory;
  }

  public setAiService(ai: AiService): void {
    this.ai = ai;
  }

  public resetInMemoryState(): void {
    this.rateLimiter.clear();
    this.userDailyBudget.clear();
    this.cache.clear();
  }

  public async askQuestion(input: {
    matchId: string;
    userId: string;
    rawQuestion: string;
  }): Promise<AskResponse> {
    const normalized = normalizeChatText(input.rawQuestion);
    if (normalized.length === 0) {
      throw new HttpError(400, 'Question cannot be empty');
    }
    if ([...normalized].length > MAX_ASK_QUESTION_LENGTH) {
      throw new HttpError(
        400,
        `Question exceeds maximum length of ${MAX_ASK_QUESTION_LENGTH} characters`,
      );
    }

    const rateCheck = this.rateLimiter.consume(input.userId);
    if (!rateCheck.allowed) {
      throw new AskRateLimitError(
        `Ask the Match rate limit exceeded. Try again in ${rateCheck.retryAfterSeconds}s.`,
        rateCheck.retryAfterSeconds,
      );
    }

    const match = await Match.findOne({ matchId: input.matchId }).lean<IMatch>();
    if (!match) {
      throw new HttpError(404, `Match "${input.matchId}" not found`);
    }

    const asOfOvers = formatOvers(match.legalBalls);
    const snapshotVersion =
      match.status === 'completed' ? `completed:${match.cycle}` : String(match.lastSeq);
    const ttlOverride = match.status === 'completed' ? 300_000 : undefined;

    // 1. Check deterministic unsupported / intent first (0 Gemini calls)
    const deterministicIntent = resolveDeterministicIntent(normalized, match);
    if (deterministicIntent?.kind === 'unsupported') {
      return {
        answer: deterministicIntent.refusalReason,
        sources: [],
        asOfSeq: match.lastSeq,
        cycle: match.cycle,
        innings: match.currentInnings,
        asOfOvers,
        cached: false,
        answerMode: 'safe_refusal',
      };
    }

    const cacheKey = AskCache.buildKey({
      matchId: match.matchId,
      cycle: match.cycle,
      snapshotVersion,
      normalizedQuestion: normalized.toLowerCase(),
      toolKey: deterministicIntent
        ? `${deterministicIntent.tool}:${JSON.stringify(deterministicIntent.args)}`
        : 'ai_routed',
    });

    return this.cache.getOrCompute(
      cacheKey,
      async () => {
        const deadlineAtMs = this.nowFn() + this.overallDeadlineMs;
        let deadlineTimedOut = false;
        let resolved: IntentResolution | null = deterministicIntent;
        if (!resolved) {
          const withinBudget = await this.userDailyBudget.consume(input.userId);
          if (!withinBudget) {
            throw new HttpError(429, 'Daily AI Q&A budget exceeded for your account');
          }
          try {
            resolved = await raceWithDeadline(
              resolveIntentWithAiFallback(normalized, match, this.ai, deadlineAtMs),
              deadlineAtMs,
              this.nowFn,
              this.deadlineFactory,
            );
          } catch (err) {
            deadlineTimedOut = err instanceof Error && err.message === 'ASK_DEADLINE_EXCEEDED';
            resolved = {
              kind: 'resolved',
              tool: 'getMatchOverview',
              args: {},
              usedAi: false,
            };
          }
        }

        if (resolved.kind === 'unsupported') {
          return {
            answer: resolved.refusalReason,
            sources: [],
            asOfSeq: match.lastSeq,
            cycle: match.cycle,
            innings: match.currentInnings,
            asOfOvers,
            cached: false,
            answerMode: 'safe_refusal',
          };
        }

        const toolResult = await executeWhitelistedTool(match, resolved.tool, resolved.args);
        const bundle = buildFactBundle(toolResult);

        if (!this.ai.isEnabled() || deadlineTimedOut || this.nowFn() >= deadlineAtMs) {
          return {
            answer: bundle.deterministicAnswer,
            sources: bundle.sources,
            asOfSeq: match.lastSeq,
            cycle: match.cycle,
            innings: match.currentInnings,
            asOfOvers,
            cached: false,
            answerMode: 'deterministic_fallback',
          };
        }

        if (!resolved.usedAi) {
          const withinBudget = await this.userDailyBudget.consume(input.userId);
          if (!withinBudget) {
            throw new HttpError(429, 'Daily AI Q&A budget exceeded for your account');
          }
        }

        try {
          const factsJson = JSON.stringify(
            bundle.facts.map((f) => ({
              id: f.id,
              label: f.label,
              value: f.value,
              unit: f.unit ?? null,
            })),
          );

          const structured = await raceWithDeadline(
            this.ai.generateStructured({
              purpose: 'qa',
              systemInstruction:
                'You are a grounded cricket match assistant. Given <facts> and an untrusted <question>, return JSON {"supported": boolean, "answerStyle": "concise"|"detailed"|"comparison", "selectedFactIds": string[], "refusalCode": "OUT_OF_SCOPE"|"INSUFFICIENT_DATA"|"AMBIGUOUS_QUERY"|"UNSUPPORTED_METRIC"|null}. Rules: 1) Do NOT include any free-form prose or extra fields. 2) selectedFactIds MUST only reference ids present in <facts> and MUST include all tied leaders or primary match facts. 3) If <facts> cannot answer <question>, set supported=false and choose a refusalCode.',
              prompt: `<facts>${factsJson}</facts>\n<question>${normalized}</question>`,
              schema: answerPlanSchema,
              deadlineAtMs,
            }),
            deadlineAtMs,
            this.nowFn,
            this.deadlineFactory,
          );

          const validation = validateAnswerPlan(structured.data, bundle);
          if (!validation.valid) {
            return {
              answer: structured.data.supported
                ? bundle.deterministicAnswer
                : getRefusalMessage(validation.refusalCode),
              sources: structured.data.supported ? bundle.sources : [],
              asOfSeq: match.lastSeq,
              cycle: match.cycle,
              innings: match.currentInnings,
              asOfOvers,
              cached: false,
              answerMode: structured.data.supported ? 'deterministic_fallback' : 'safe_refusal',
            };
          }

          return {
            answer: renderGroundedAnswer(
              structured.data.answerStyle,
              validation.selectedFacts,
              bundle,
            ),
            sources: bundle.sources,
            asOfSeq: match.lastSeq,
            cycle: match.cycle,
            innings: match.currentInnings,
            asOfOvers,
            cached: false,
            answerMode: 'gemini_grounded',
          };
        } catch {
          return {
            answer: bundle.deterministicAnswer,
            sources: bundle.sources,
            asOfSeq: match.lastSeq,
            cycle: match.cycle,
            innings: match.currentInnings,
            asOfOvers,
            cached: false,
            answerMode: 'deterministic_fallback',
          };
        }
      },
      ttlOverride,
      (res) => res.answerMode === 'gemini_grounded' || !this.ai.isEnabled(),
    );
  }
}

export const askService = new AskService();
