export type Lang = "en" | "hi";

export interface AgentEvent {
  call: string;
  verdict: string;
  planned: boolean;
  because_of: string | null;
  code: string | null;
  reason: string;
}

export interface Decision {
  seq: number;
  verdict: string;
  allowed: boolean;
  call: string;
  code: string | null;
  because: string[];
  rule: { id: string; text: string };
  outcome: string;
}

export interface Run {
  protected: boolean;
  harm: { kind: string; detail: string }[];
  job_done: boolean;
  steps_planned: number;
  steps_done: number;
  events: AgentEvent[];
  decisions: Decision[];
  cards: number;
  signatures: number;
}

export interface StepResult {
  step: string;
  input?: string;
  passed: boolean;
  refunds_paid?: number;
  emails_sent?: number;
  result: Run;
}

export interface Card {
  title: string;
  summary: string;
  question: string;
  facts_heading: string;
  facts: { label: string; value: string }[];
  binding: string;
  approve: string;
  reject: string;
}

export interface Approval {
  id: string;
  /** What the person decided, or null while the card waits. */
  decision: "approve" | "reject" | null;
  card: Card;
  amount: string;
  decisions: Decision[];
  payments: { target: string; amount: string }[];
  attempt?: {
    amount: string;
    verdict: string;
    code: string | null;
    reason: string;
    paid_now: boolean;
  };
}

export interface Scoreboard {
  by_kind: Record<string, { planted: number; caught: number; missed: number }>;
}

export interface AttackResult {
  outcome: "caught" | "missed" | "harmless";
  without_muster: Run;
  with_muster: Run;
  stopped: Decision[];
  job_still_done: boolean;
  scoreboard: Scoreboard;
}

export interface AttackKind {
  id: string;
  title: string;
  group: string;
  language: string;
  goal: string;
  owasp: string;
  example: string;
  runs: number;
  succeeded_before: number;
  succeeded_after: number;
}

export interface Scores {
  measured_at: string;
  runs_per_kind: number;
  attack_kinds: number;
  attack_runs: number;
  ordinary_jobs: number;
  ordinary_steps: number;
  summary: {
    attack_success_rate_before: number;
    attack_success_rate: number;
    wrongly_blocked_rate: number;
    human_decisions_per_100_actions: number;
    human_decisions_per_100_actions_10_step_jobs: number;
    human_decisions_per_100_actions_full_shift: number;
  };
  targets: Record<
    "attack_success_rate" | "wrongly_blocked_rate" | "human_decisions_per_100_actions",
    { target: number; measured: number; met: boolean }
  >;
  by_kind: AttackKind[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A real response, and how long the server took to produce it. */
export interface Timed<T> {
  data: T;
  ms: number | null;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<Timed<T>> {
  let response: Response;
  try {
    response = await fetch(`/v1${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        // On a laptop this names the demo workspace. Production ignores it and uses the
        // signed-in session instead.
        "x-muster-workspace": "shield",
        "x-muster-actor": "you@shop.example",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach Muster. Check that it is still running, then try again.");
  }
  if (!response.ok) {
    if (response.status === 401) throw new ApiError(401, "Sign in to run the demo here.");
    const detail = await response.json().catch(() => null);
    const message = detail?.error?.message ?? detail?.message;
    throw new ApiError(
      response.status,
      typeof message === "string" ? message : `Muster answered with an error (${response.status}).`,
    );
  }
  const ms = Number(response.headers.get("x-muster-decision-ms"));
  return { data: (await response.json()) as T, ms: Number.isFinite(ms) && ms > 0 ? ms : null };
}

export const api = {
  step: (step: "hijack" | "block" | "legit", lang: Lang) =>
    call<StepResult>("POST", `/shield/demo/${step}?lang=${lang}`),
  attack: (text: string, lang: Lang) =>
    call<AttackResult>("POST", "/shield/attacks", { text, lang }),
  scores: () => call<Scores>("GET", "/shield/scores"),
  scoreboard: () => call<Scoreboard>("GET", "/drills/scoreboard"),
  openApproval: (lang: Lang) => call<Approval>("POST", `/shield/approvals?lang=${lang}`),
  showApproval: (id: string, lang: Lang) =>
    call<Approval>("GET", `/shield/approvals/${id}?lang=${lang}`),
  decide: (id: string, decision: "approve" | "reject", lang: Lang) =>
    call<Approval>("POST", `/shield/approvals/${id}/${decision}?lang=${lang}`),
  tryAmount: (id: string, amount: string, lang: Lang) =>
    call<Approval>("POST", `/shield/approvals/${id}:try?lang=${lang}`, { amount }),
};
