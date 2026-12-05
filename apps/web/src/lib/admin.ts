// Admin page shapes shared by the server and the browser.

export interface JobStatus {
  running: boolean;
  lastStartedAt: string | null;
  lastSucceededAt: string | null;
  lastError: string | null;
}

/** The keeper's GET /health body. */
export interface KeeperHealth {
  ok: boolean;
  now: string;
  authority: string;
  database: string;
  ladders: {
    creating: number;
    open: number;
    settling: number;
    review: string[];
    overdue: string[];
  };
  jobs: Record<string, JobStatus>;
}

export interface AdminOverview {
  keeperUrl: string | null;
  /** Null when no keeper is configured or it didn't answer. */
  health: KeeperHealth | null;
  keeper: { address: string; sol: number | null };
  sponsor: { address: string; sol: number | null } | null;
}

/** Below this the keeper can build only a few more ladders (about 0.2 SOL each). */
export const LOW_KEEPER_SOL = 1;
/** The sponsor pays fees and account rent for traders without SOL. */
export const LOW_SPONSOR_SOL = 0.2;
