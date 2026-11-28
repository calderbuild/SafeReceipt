export interface OffChainTrace {
  declaredIntent?: { declaredScope?: string[]; budgetMs?: number } | null;
  events?: { stage?: string; data?: Record<string, unknown> | null }[];
  durationMs?: number;
}

export interface PolicyFinding {
  id: string;
  severity: "critical" | "high" | "medium" | "low";
  message: string;
  detail?: Record<string, unknown>;
}

export interface PolicyResult {
  score: number;
  verified: boolean;
  rulesTriggered: string[];
  findings: PolicyFinding[];
  riskLevel: "low" | "medium" | "high";
}

export declare function evaluatePolicy(trace: OffChainTrace): PolicyResult;
