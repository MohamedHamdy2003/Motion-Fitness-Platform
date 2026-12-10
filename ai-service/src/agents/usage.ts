export interface AiTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

function toPositiveInt(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function readSingleUsageObject(raw: unknown): AiTokenUsage {
  if (!raw || typeof raw !== 'object') {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  const u = raw as Record<string, unknown>;
  const nestedRaw =
    u.raw && typeof u.raw === 'object'
      ? (u.raw as Record<string, unknown>)
      : null;
  const providerRaw =
    nestedRaw?.raw && typeof nestedRaw.raw === 'object'
      ? (nestedRaw.raw as Record<string, unknown>)
      : null;
  const nestedIn =
    nestedRaw?.inputTokens && typeof nestedRaw.inputTokens === 'object'
      ? (nestedRaw.inputTokens as Record<string, unknown>)
      : null;
  const nestedOut =
    nestedRaw?.outputTokens && typeof nestedRaw.outputTokens === 'object'
      ? (nestedRaw.outputTokens as Record<string, unknown>)
      : null;

  const inputTokens =
    toPositiveInt(u.inputTokens) ||
    toPositiveInt(u.promptTokens) ||
    toPositiveInt(u.promptTokenCount) ||
    toPositiveInt(nestedIn?.total) ||
    toPositiveInt(providerRaw?.promptTokenCount);

  const baseOutputTokens =
    toPositiveInt(u.outputTokens) ||
    toPositiveInt(u.completionTokens) ||
    toPositiveInt(u.candidatesTokenCount) ||
    toPositiveInt(nestedOut?.total) ||
    toPositiveInt(providerRaw?.candidatesTokenCount);
  const thoughtsTokens =
    toPositiveInt(providerRaw?.thoughtsTokenCount) ||
    toPositiveInt(u.thoughtsTokenCount);
  const outputTokens =
    toPositiveInt(nestedOut?.total) > 0 || toPositiveInt(u.outputTokens) > 0
      ? Math.max(
          baseOutputTokens,
          toPositiveInt(providerRaw?.candidatesTokenCount) + thoughtsTokens,
        )
      : baseOutputTokens + thoughtsTokens;

  const totalRaw =
    toPositiveInt(u.totalTokens) ||
    toPositiveInt(u.totalTokenCount) ||
    toPositiveInt(providerRaw?.totalTokenCount);

  const totalTokens = Math.max(inputTokens + outputTokens, totalRaw);
  return { inputTokens, outputTokens, totalTokens };
}

export function extractTokenUsage(responseOrUsage: unknown): AiTokenUsage {
  if (!responseOrUsage || typeof responseOrUsage !== 'object') {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  const obj = responseOrUsage as Record<string, unknown>;

  const direct = readSingleUsageObject(obj);
  if (direct.totalTokens > 0) return direct;

  const fromUsage = readSingleUsageObject(obj.usage);
  if (fromUsage.totalTokens > 0) return fromUsage;

  const fromTotalUsage = readSingleUsageObject(obj.totalUsage);
  if (fromTotalUsage.totalTokens > 0) return fromTotalUsage;

  if (Array.isArray(obj.steps) && obj.steps.length > 0) {
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    for (const step of obj.steps) {
      if (!step || typeof step !== 'object') continue;
      const stepUsage = readSingleUsageObject(
        (step as Record<string, unknown>).usage,
      );
      inputTokens += stepUsage.inputTokens;
      outputTokens += stepUsage.outputTokens;
      totalTokens += stepUsage.totalTokens;
    }
    if (totalTokens > 0) {
      return {
        inputTokens,
        outputTokens,
        totalTokens: Math.max(inputTokens + outputTokens, totalTokens),
      };
    }
  }

  return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
}
