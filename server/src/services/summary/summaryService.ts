import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { InningsSummary } from '../../models/InningsSummary.js';
import { Match } from '../../models/Match.js';
import { aiService, type AiService } from '../ai/index.js';
import { selectDeterministicHighlights } from './highlightSelector.js';
import { buildCompletedInningsHighlights } from './inningsFactBuilder.js';
import {
  SUMMARY_VERSION,
  type CompletedInningsFacts,
  type InningsSummaryResponse,
  type SummaryHighlightCandidate,
} from './summary.types.js';
import { SummaryRateLimiter, UserDailySummaryBudget } from './summaryRateLimiter.js';
import { renderSummaryHighlights } from './summaryRenderer.js';
import { summaryPlanSchema, validateSummaryPlan } from './summaryValidator.js';

export class SummaryRateLimitError extends HttpError {
  public readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(429, message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function raceWithDeadline<T>(promise: Promise<T>, deadlineAtMs: number): Promise<T> {
  const remaining = deadlineAtMs - Date.now();
  if (remaining <= 0) {
    throw new Error('SUMMARY_DEADLINE_EXCEEDED');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('SUMMARY_DEADLINE_EXCEEDED')), remaining);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildResponsePayload(input: {
  facts: CompletedInningsFacts;
  candidateMap: Map<string, SummaryHighlightCandidate>;
  selectedIds: [string, string, string];
  summaryMode: 'gemini_grounded' | 'deterministic_fallback';
  summaryStyle: 'balanced' | 'batting_focused' | 'bowling_focused';
  cached: boolean;
}): InningsSummaryResponse {
  return {
    matchId: input.facts.matchId,
    cycle: input.facts.cycle,
    innings: input.facts.innings,
    finalSeq: input.facts.finalSeq,
    team: input.facts.battingTeam,
    bowlingTeam: input.facts.bowlingTeam,
    score: {
      runs: input.facts.runs,
      wickets: input.facts.wickets,
      overs: input.facts.overs,
      runRate: input.facts.runRate,
    },
    target: input.facts.target,
    result: input.facts.result,
    highlights: renderSummaryHighlights(input.selectedIds, input.candidateMap),
    summaryMode: input.summaryMode,
    summaryStyle: input.summaryStyle,
    cached: input.cached,
  };
}

export class SummaryService {
  private ai: AiService;
  private readonly rateLimiter: SummaryRateLimiter;
  private readonly userDailyBudget: UserDailySummaryBudget;
  private readonly overallDeadlineMs: number;
  private readonly inFlight = new Map<string, Promise<InningsSummaryResponse>>();

  constructor(options?: {
    ai?: AiService;
    rateLimiter?: SummaryRateLimiter;
    userDailyBudget?: UserDailySummaryBudget;
    overallDeadlineMs?: number;
  }) {
    this.ai = options?.ai ?? aiService;
    this.rateLimiter =
      options?.rateLimiter ??
      new SummaryRateLimiter({
        maxAttempts: env.SUMMARY_RATE_LIMIT_MAX,
        windowMs: env.SUMMARY_RATE_LIMIT_WINDOW_MS,
      });
    this.userDailyBudget =
      options?.userDailyBudget ??
      new UserDailySummaryBudget({
        dailyLimit: env.SUMMARY_USER_DAILY_LIMIT,
      });
    this.overallDeadlineMs = options?.overallDeadlineMs ?? env.SUMMARY_OVERALL_DEADLINE_MS;
  }

  public setAiService(ai: AiService): void {
    this.ai = ai;
  }

  public resetInMemoryState(): void {
    this.rateLimiter.clear();
    this.userDailyBudget.clear();
    this.inFlight.clear();
  }

  private async resolveMatchAndData(input: {
    matchId: string;
    innings: number;
    cycle?: number;
  }) {
    if (input.innings !== 1 && input.innings !== 2) {
      throw new HttpError(400, 'Innings must be 1 or 2');
    }

    const match = await Match.findOne({ matchId: input.matchId });
    if (!match) {
      throw new HttpError(404, `Match "${input.matchId}" not found`);
    }

    const targetCycle = input.cycle ?? match.cycle;
    if (!Number.isInteger(targetCycle) || targetCycle < 1) {
      throw new HttpError(400, 'Cycle must be a positive integer');
    }

    return buildCompletedInningsHighlights(match, targetCycle, input.innings);
  }

  /**
   * Public GET summary endpoint: never triggers Gemini calls.
   * Returns persisted Gemini highlight selection if already generated, otherwise deterministic summary.
   */
  public async getSummary(input: {
    matchId: string;
    innings: number;
    cycle?: number;
  }): Promise<InningsSummaryResponse> {
    const { facts, candidates, candidateMap } = await this.resolveMatchAndData(input);

    const existing = await InningsSummary.findOne({
      matchId: facts.matchId,
      cycle: facts.cycle,
      innings: facts.innings,
      finalSeq: facts.finalSeq,
      summaryVersion: SUMMARY_VERSION,
    }).lean();

    if (existing && existing.selectedHighlightIds.length === 3) {
      const check = validateSummaryPlan(
        {
          selectedHighlightIds: existing.selectedHighlightIds as [string, string, string],
          summaryStyle: existing.summaryStyle,
        },
        candidateMap,
      );
      if (check.valid) {
        return buildResponsePayload({
          facts,
          candidateMap,
          selectedIds: check.selectedIds,
          summaryMode: 'gemini_grounded',
          summaryStyle: existing.summaryStyle,
          cached: true,
        });
      }
    }

    const deterministicIds = selectDeterministicHighlights(candidates);
    return buildResponsePayload({
      facts,
      candidateMap,
      selectedIds: deterministicIds,
      summaryMode: 'deterministic_fallback',
      summaryStyle: 'balanced',
      cached: false,
    });
  }

  /**
   * Authenticated on-demand AI enhancement endpoint.
   * Reuses persistent InningsSummary cache across users/restarts and deduplicates concurrent generations.
   */
  public async generateSummary(input: {
    matchId: string;
    innings: number;
    cycle?: number;
    userId: string;
  }): Promise<InningsSummaryResponse> {
    const rateCheck = this.rateLimiter.consume(input.userId);
    if (!rateCheck.allowed) {
      throw new SummaryRateLimitError(
        `Summary generation rate limit exceeded. Try again in ${rateCheck.retryAfterSeconds}s.`,
        rateCheck.retryAfterSeconds,
      );
    }

    const { facts, candidates, candidateMap } = await this.resolveMatchAndData(input);

    // 1. Check persistent MongoDB cache first (consumes 0 daily budget & 0 Gemini quota)
    const existing = await InningsSummary.findOne({
      matchId: facts.matchId,
      cycle: facts.cycle,
      innings: facts.innings,
      finalSeq: facts.finalSeq,
      summaryVersion: SUMMARY_VERSION,
    }).lean();

    if (existing && existing.selectedHighlightIds.length === 3) {
      const check = validateSummaryPlan(
        {
          selectedHighlightIds: existing.selectedHighlightIds as [string, string, string],
          summaryStyle: existing.summaryStyle,
        },
        candidateMap,
      );
      if (check.valid) {
        return buildResponsePayload({
          facts,
          candidateMap,
          selectedIds: check.selectedIds,
          summaryMode: 'gemini_grounded',
          summaryStyle: existing.summaryStyle,
          cached: true,
        });
      }
    }

    const dedupeKey = `${facts.matchId}:${facts.cycle}:${facts.innings}:${facts.finalSeq}:${SUMMARY_VERSION}`;
    const pending = this.inFlight.get(dedupeKey);
    if (pending) {
      const res = await pending;
      return { ...res, cached: res.summaryMode === 'gemini_grounded' };
    }

    const runPromise = (async (): Promise<InningsSummaryResponse> => {
      const deterministicIds = selectDeterministicHighlights(candidates);

      if (!this.ai.isEnabled()) {
        return buildResponsePayload({
          facts,
          candidateMap,
          selectedIds: deterministicIds,
          summaryMode: 'deterministic_fallback',
          summaryStyle: 'balanced',
          cached: false,
        });
      }

      const withinBudget = await this.userDailyBudget.consume(input.userId);
      if (!withinBudget) {
        throw new HttpError(429, 'Daily AI summary generation budget exceeded for your account');
      }

      const deadlineAtMs = Date.now() + this.overallDeadlineMs;

      try {
        const candidatesJson = JSON.stringify(
          candidates.map((c) => ({
            id: c.id,
            category: c.category,
            title: c.title,
            text: c.text,
          })),
        );

        const structured = await raceWithDeadline(
          this.ai.generateStructured({
            purpose: 'summary',
            fallbackModel: null, // Preserve summary budget on primary model only
            systemInstruction:
              'You are a cricket match analyst. Given verified <candidates>, select EXACTLY 3 distinct highlight IDs and a summaryStyle ("balanced"|"batting_focused"|"bowling_focused"). Return JSON {"selectedHighlightIds": [id1, id2, id3], "summaryStyle": "balanced"|"batting_focused"|"bowling_focused"}. Rules: 1) Use ONLY ids present in <candidates>. 2) All 3 ids MUST be unique. 3) Do NOT include any extra fields or prose.',
            prompt: `<innings>${facts.innings}</innings>\n<score>${facts.runs}/${facts.wickets} (${facts.overs} ov)</score>\n<candidates>${candidatesJson}</candidates>`,
            schema: summaryPlanSchema,
            deadlineAtMs,
          }),
          deadlineAtMs,
        );

        const validation = validateSummaryPlan(structured.data, candidateMap);
        if (!validation.valid) {
          return buildResponsePayload({
            facts,
            candidateMap,
            selectedIds: deterministicIds,
            summaryMode: 'deterministic_fallback',
            summaryStyle: 'balanced',
            cached: false,
          });
        }

        await InningsSummary.findOneAndUpdate(
          {
            matchId: facts.matchId,
            cycle: facts.cycle,
            innings: facts.innings,
            finalSeq: facts.finalSeq,
            summaryVersion: SUMMARY_VERSION,
          },
          {
            $setOnInsert: {
              matchId: facts.matchId,
              cycle: facts.cycle,
              innings: facts.innings,
              finalSeq: facts.finalSeq,
              summaryVersion: SUMMARY_VERSION,
              selectedHighlightIds: validation.selectedIds,
              summaryStyle: structured.data.summaryStyle,
              modelName: structured.model,
              generatedAt: new Date(),
            },
          },
          { upsert: true, new: true },
        );

        return buildResponsePayload({
          facts,
          candidateMap,
          selectedIds: validation.selectedIds,
          summaryMode: 'gemini_grounded',
          summaryStyle: structured.data.summaryStyle,
          cached: false,
        });
      } catch {
        return buildResponsePayload({
          facts,
          candidateMap,
          selectedIds: deterministicIds,
          summaryMode: 'deterministic_fallback',
          summaryStyle: 'balanced',
          cached: false,
        });
      }
    })().finally(() => {
      this.inFlight.delete(dedupeKey);
    });

    this.inFlight.set(dedupeKey, runPromise);
    return runPromise;
  }
}

export const summaryService = new SummaryService();
