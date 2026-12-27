export const efforts = ["none", "low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof efforts)[number];
export interface ChatGPTSettings {
  reasoningEffort?: ReasoningEffort;
  parallelism?: number;
}

export function modelEfforts(model: string, advertised?: readonly ReasoningEffort[]) {
  if (advertised) return advertised;
  if (/^gpt-6(?:\.\d+)?-(luna|terra)(?:-|$)/.test(model)) return efforts;
  if (/^gpt-6(?:\.\d+)?-(sol|astra)(?:-|$)/.test(model)) return efforts.slice(1);
  return [];
}

export function parallelism(value?: number) {
  return value === 1 || value === 2 ? value : 3;
}
