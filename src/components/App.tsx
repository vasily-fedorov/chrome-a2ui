import React from "react";
import { A2uiSurface, MarkdownContext } from "@a2ui/react/v0_9";
import { renderMarkdown } from "@a2ui/markdown-it";
import { A2uiSession, type AnySurface } from "../a2ui/session";
import { toAppError } from "../errors";
import { authHeaders, writeConfig, writeHistory, type AuthConfig, type OriginConfig } from "../storage";
import { createTransport } from "../transport";
import type { ChatMessage, InboundEvent, OutgoingInput, Protocol, Transport } from "../transport/types";
import { AuthModal } from "./AuthModal";
import { Canvas } from "./Canvas";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { SurfaceErrorBoundary } from "./SurfaceErrorBoundary";
import { initialState, reduce, type AppState } from "./appState";

export interface AppProps {
  origin: string;
  config?: OriginConfig;
  agentName: string;
  endpoint: string;
  pageUrl?: string;
  protocol: Protocol;
  authRequired?: boolean;
  /** История диалога AG-UI, сохранённая с прошлой загрузки. */
  history?: ChatMessage[];
  fetchImpl?: typeof fetch;
}

export function App(props: AppProps): React.ReactElement {
  const { origin, agentName, endpoint } = props;
  const [state, dispatch] = React.useReducer(
    reduce,
    initialState(
      props.config ?? {
        protocol: props.protocol,
        auth: { type: "none" },
        force: false,
        updatedAt: Date.now(),
      },
      agentName,
      endpoint,
      props.authRequired ?? false,
    ),
  );
  const [surfaces, setSurfaces] = React.useState<AnySurface[]>([]);
  const [config, setConfig] = React.useState<OriginConfig | undefined>(props.config);
  const sessionRef = React.useRef<A2uiSession | undefined>(undefined);
  const transportRef = React.useRef<Transport | undefined>(undefined);
  const endpointRef = React.useRef(endpoint);
  const lastInput = React.useRef<OutgoingInput | undefined>(undefined);
  const historyRef = React.useRef<ChatMessage[]>(props.history ?? []);
  // Номер запуска: сброс/смена протокола гасят ответы прерванного потока.
  const runToken = React.useRef(0);

  const ensureSession = (): A2uiSession => {
    if (!sessionRef.current) {
      sessionRef.current = new A2uiSession({
        onAction: (action) => {
          void send({ kind: "action", action });
        },
        onError: (error) => {
          const appError = toAppError(error);
          dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
        },
      });
    }
    return sessionRef.current;
  };

  const ensureTransport = (): Transport => {
    if (!transportRef.current) {
      transportRef.current = createTransport({
        protocol: state.protocol,
        endpoint: endpointRef.current,
        headers: authHeaders(config?.auth ?? { type: "none" }),
        capabilities: ensureSession().capabilities(),
        threadId: config?.threadId,
        history: historyRef.current,
        onHistory: (messages) => {
          historyRef.current = messages;
          void writeHistory(origin, messages).catch(() => undefined);
        },
        fetchImpl: props.fetchImpl,
      });
    }
    return transportRef.current;
  };

  const syncSurfaces = (session: A2uiSession): void => {
    const list = session.surfaces();
    setSurfaces(list);
    dispatch({ type: "setSurfaces", surfaceIds: list.map((surface) => surface.id) });
  };

  const handleEvent = (event: InboundEvent, session: A2uiSession): void => {
    if (event.kind === "messages") {
      session.ingest(event.messages);
      syncSurfaces(session);
      return;
    }
    if (event.kind === "status") {
      dispatch({ type: "appendStatus", text: event.text });
      return;
    }
    if (event.kind === "error") {
      const appError = toAppError(event.error);
      dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
    }
  };

  /** AG-UI держит диалог на клиенте: сброс стирает и историю реплик. */
  const clearHistory = (): void => {
    historyRef.current = [];
    void writeHistory(origin, []).catch(() => undefined);
  };

  const persist = (next: OriginConfig): void => {
    setConfig(next);
    void writeConfig(origin, next).catch(() => undefined);
  };

  const persistPatch = (patch: Partial<OriginConfig>): void => {
    const base: OriginConfig = config ?? {
      protocol: state.protocol,
      auth: { type: "none" },
      force: false,
      updatedAt: Date.now(),
    };
    persist({ ...base, ...patch, updatedAt: Date.now() });
  };

  /**
   * Keep the AG-UI thread of the dialog.  A reload otherwise generates a new
   * thread id and the next message starts a session with no history, while the
   * server still holds the previous one under the old id.
   */
  const rememberThreadId = (threadId: string | undefined): void => {
    if (!threadId || threadId.length === 0 || threadId === config?.threadId) return;
    persistPatch({ threadId });
  };

  const send = async (input: OutgoingInput): Promise<void> => {
    lastInput.current = input;
    const token = ++runToken.current;
    const session = ensureSession();
    const transport = ensureTransport();
    dispatch({ type: "setStreaming", value: true });
    dispatch({ type: "clearError" });
    try {
      for await (const event of transport.send(input)) {
        if (token !== runToken.current) return;
        handleEvent(event, session);
      }
    } catch (error) {
      if (token !== runToken.current) return;
      const appError = toAppError(error);
      dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
    } finally {
      if (token === runToken.current) {
        dispatch({ type: "setStreaming", value: false });
        syncSurfaces(session);
        rememberThreadId(transport.threadId);
      }
    }
  };

  const saveAuth = (auth: AuthConfig, nextEndpoint?: string): void => {
    const savedEndpoint = nextEndpoint?.trim() || undefined;
    const endpointChanged = savedEndpoint !== config?.endpoint;
    endpointRef.current = savedEndpoint ?? props.endpoint;
    persistPatch({
      auth,
      force: true,
      endpoint: savedEndpoint,
      // Another endpoint is another agent: its dialog starts a new thread.
      ...(endpointChanged ? { threadId: undefined } : {}),
    });
    runToken.current += 1;
    transportRef.current = undefined;
    if (endpointChanged) clearHistory();
    dispatch({ type: "closeAuth" });
    if (lastInput.current) void send(lastInput.current);
    else if (typeof location !== "undefined") location.reload();
  };

  const changeProtocol = (protocol: Protocol): void => {
    dispatch({ type: "setProtocol", protocol });
    runToken.current += 1;
    transportRef.current?.abort();
    transportRef.current = undefined;
    persistPatch({ protocol, force: true });
  };

  const reset = (): void => {
    // "Сброс сессии" гасит текущий поток и открывает новый диалог: новая
    // поверхность, пустая история и новый threadId у следующего сообщения.
    runToken.current += 1;
    transportRef.current?.abort();
    transportRef.current = undefined;
    sessionRef.current?.reset();
    sessionRef.current = undefined;
    setSurfaces([]);
    dispatch({ type: "setSurfaces", surfaceIds: [] });
    dispatch({ type: "setStreaming", value: false });
    dispatch({ type: "clearStatus" });
    dispatch({ type: "clearError" });
    if (config?.threadId !== undefined) persistPatch({ threadId: undefined });
    clearHistory();
  };

  React.useEffect(() => () => sessionRef.current?.dispose(), []);

  const surfaceById = new Map(surfaces.map((surface) => [surface.id, surface]));

  return React.createElement(
    "div",
    {
      className:
        "a2ui-shell flex h-screen flex-col bg-[var(--a2ui-color-background)] text-[var(--a2ui-color-on-background)]",
      "data-a2ui-app": "1",
    },
    React.createElement(Header, {
      agentName: state.agentName,
      endpoint: state.endpoint,
      protocol: state.protocol,
      config,
      streaming: state.streaming,
      onProtocol: changeProtocol,
      onAuth: () => dispatch({ type: "openAuth" }),
      onReset: reset,
    }),
    React.createElement(
      MarkdownContext.Provider,
      { value: renderMarkdown },
      React.createElement(Canvas, {
        surfaceIds: state.surfaceIds,
        error: state.error,
        status: state.status,
        loading: state.streaming,
        onDismissError: () => dispatch({ type: "clearError" }),
        children: (id: string) => {
          const surface = surfaceById.get(id);
          if (!surface) return null;
          return React.createElement(
            SurfaceErrorBoundary,
            { surfaceId: id, key: id },
            React.createElement(A2uiSurface, { surface: surface as never }),
          );
        },
      }),
    ),
    React.createElement(Footer, {
      disabled: state.streaming,
      onSend: (text) => void send({ kind: "text", text }),
    }),
    React.createElement(AuthModal, {
      open: state.authOpen,
      initial: config?.auth ?? { type: "none" },
      initialEndpoint: config?.endpoint,
      pageUrl: props.pageUrl,
      onSave: saveAuth,
      onClose: () => dispatch({ type: "closeAuth" }),
    }),
  );
}
