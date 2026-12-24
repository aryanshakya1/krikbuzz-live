import { GoogleGenAI } from '@google/genai';
import type { AiUsageMetadata } from './types.js';

export interface DiscoveredModel {
  name: string;
  displayName?: string;
  supportedActions: string[];
}

export interface GenerateContentInput {
  model: string;
  prompt: string;
  systemInstruction?: string;
  responseMimeType?: string;
  timeoutMs: number;
}

export interface GenerateContentOutput {
  text: string;
  usage: AiUsageMetadata | null;
}

export interface CreateDecisionInput {
  model: string;
  input: string;
  instructions: string;
  timeoutMs: number;
}

export interface CreateDecisionOutput {
  flagged: boolean;
  confidence: number | null;
  usage: AiUsageMetadata | null;
}

export interface GeminiClientAdapter {
  listModels(): Promise<DiscoveredModel[]>;
  generateContent(input: GenerateContentInput): Promise<GenerateContentOutput>;
  createDecision(input: CreateDecisionInput): Promise<CreateDecisionOutput>;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, abortController?: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      abortController?.abort();
      const err = new Error(`Gemini request timed out after ${timeoutMs} ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export class SdkGeminiClient implements GeminiClientAdapter {
  private readonly sdk: GoogleGenAI;

  constructor(apiKey: string) {
    // Disable SDK-level automatic retries (defaults to 5) so QuotaManager accounts for every attempt.
    this.sdk = new GoogleGenAI({
      apiKey,
      httpOptions: {
        retryOptions: { attempts: 1 },
      },
    });
  }

  public async listModels(): Promise<DiscoveredModel[]> {
    const pager = await this.sdk.models.list({ config: { pageSize: 50 } });
    const models: DiscoveredModel[] = [];
    for await (const item of pager) {
      if (item.name) {
        models.push({
          name: item.name.replace(/^models\//, ''),
          displayName: item.displayName,
          supportedActions: item.supportedActions ?? [],
        });
      }
    }
    return models;
  }

  public async generateContent(input: GenerateContentInput): Promise<GenerateContentOutput> {
    const controller = new AbortController();
    const requestPromise = this.sdk.models.generateContent({
      model: input.model,
      contents: input.prompt,
      config: {
        ...(input.systemInstruction ? { systemInstruction: input.systemInstruction } : {}),
        ...(input.responseMimeType ? { responseMimeType: input.responseMimeType } : {}),
        abortSignal: controller.signal,
      },
    });

    const response = await withTimeout(requestPromise, input.timeoutMs, controller);
    const meta = response.usageMetadata;
    const usage: AiUsageMetadata | null = meta
      ? {
          promptTokens: meta.promptTokenCount ?? 0,
          candidatesTokens: meta.candidatesTokenCount ?? 0,
          totalTokens: meta.totalTokenCount ?? (meta.promptTokenCount ?? 0) + (meta.candidatesTokenCount ?? 0),
        }
      : null;

    return {
      text: response.text ?? '',
      usage,
    };
  }

  public async createDecision(input: CreateDecisionInput): Promise<CreateDecisionOutput> {
    const controller = new AbortController();
    const requestPromise = this.sdk.decisions.create(
      {
        model: input.model,
        input: input.input,
        questions: {
          is_abusive: {
            type: 'noul',
            instructions: input.instructions,
          },
        },
      },
      { signal: controller.signal },
    );

    const response = await withTimeout(requestPromise, input.timeoutMs, controller);
    const answer = response.answers?.is_abusive;

    let flagged = false;
    let confidence: number | null = null;
    if (answer && 'noul' in answer && typeof answer.noul === 'number') {
      flagged = answer.noul >= 0.5;
      confidence = typeof answer.confidence === 'number' ? answer.confidence : Math.max(answer.noul, 1 - answer.noul);
    }

    const usageMeta = response.usage;
    const usage: AiUsageMetadata | null = usageMeta
      ? {
          promptTokens: usageMeta.total_input_tokens ?? 0,
          candidatesTokens: usageMeta.total_output_tokens ?? 0,
          totalTokens: usageMeta.total_tokens ?? usageMeta.total_input_tokens ?? 0,
        }
      : null;

    return { flagged, confidence, usage };
  }
}
