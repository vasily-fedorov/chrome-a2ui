export const CONNECT_TIMEOUT_MS = 15_000;
export const IDLE_TIMEOUT_MS = 120_000;

export interface TimeoutOptions {
  connectMs?: number;
  idleMs?: number;
}

export interface ResolvedTimeouts {
  connectMs: number;
  idleMs: number;
}

export function resolveTimeouts(options?: TimeoutOptions): ResolvedTimeouts {
  return {
    connectMs: options?.connectMs ?? CONNECT_TIMEOUT_MS,
    idleMs: options?.idleMs ?? IDLE_TIMEOUT_MS,
  };
}

export interface ConnectGuard {
  signal: AbortSignal;
  timedOut(): boolean;
  dispose(): void;
}

export function connectGuard(timeoutMs: number, userSignal: AbortSignal): ConnectGuard {
  const controller = new AbortController();
  let timedOut = false;
  const onUserAbort = () => controller.abort();

  if (userSignal.aborted) {
    controller.abort();
  } else {
    userSignal.addEventListener("abort", onUserAbort, { once: true });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer);
      userSignal.removeEventListener("abort", onUserAbort);
    },
  };
}


