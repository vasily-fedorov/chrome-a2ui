import type { ErrorCode } from "../errors";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";

export interface AppState {
  protocol: Protocol;
  agentName: string;
  endpoint: string;
  streaming: boolean;
  status: string;
  error?: { code: ErrorCode; message: string };
  surfaceIds: string[];
  authOpen: boolean;
  authType: "none" | "bearer" | "apiKey";
}

export type AppAction =
  | { type: "setProtocol"; protocol: Protocol }
  | { type: "setStreaming"; value: boolean }
  | { type: "appendStatus"; text: string }
  | { type: "setError"; error: { code: ErrorCode; message: string } }
  | { type: "clearError" }
  | { type: "clearStatus" }
  | { type: "setSurfaces"; surfaceIds: string[] }
  | { type: "openAuth" }
  | { type: "closeAuth" };

export function initialState(
  config: OriginConfig | undefined,
  agentName = "",
  endpoint = "",
  authRequired = false,
): AppState {
  return {
    protocol: config?.protocol ?? "ag-ui",
    agentName,
    endpoint,
    streaming: false,
    status: "",
    surfaceIds: [],
    authOpen: authRequired,
    authType: config?.auth.type ?? "none",
  };
}

export function reduce(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "setProtocol":
      return { ...state, protocol: action.protocol };
    case "setStreaming":
      return { ...state, streaming: action.value, status: action.value ? "" : state.status };
    case "appendStatus":
      return { ...state, status: state.status + action.text };
    case "setError":
      return {
        ...state,
        error: action.error,
        authOpen: state.authOpen || action.error.code === "AUTH_REQUIRED",
      };
    case "clearError":
      return { ...state, error: undefined };
    case "clearStatus":
      return { ...state, status: "" };
    case "setSurfaces":
      return { ...state, surfaceIds: action.surfaceIds };
    case "openAuth":
      return { ...state, authOpen: true };
    case "closeAuth":
      return { ...state, authOpen: false };
    default:
      return state;
  }
}
