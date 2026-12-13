import React from "react";
import { A2uiSurface, MarkdownContext } from "@a2ui/react/v0_9";
import { renderMarkdown } from "@a2ui/markdown-it";
import { A2uiSession, type AnySurface } from "../a2ui/session";
import { toAppError } from "../errors";
import { authHeaders, writeConfig, type AuthConfig, type OriginConfig } from "../storage";
import { createTransport } from "../transport";
import type { InboundEvent, OutgoingInput, Protocol, Transport } from "../transport/types";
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

  const send = async (input: OutgoingInput): Promise<void> => {
    lastInput.current = input;
    const session = ensureSession();
    const transport = ensureTransport();
    dispatch({ type: "setStreaming", value: true });
    dispatch({ type: "clearError" });
    try {
      for await (const event of transport.send(input)) {
        handleEvent(event, session);
      }
    } catch (error) {
      const appError = toAppError(error);
      dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
    } finally {
      dispatch({ type: "setStreaming", value: false });
      syncSurfaces(session);
    }
  };

  const persist = (next: OriginConfig): void => {
    setConfig(next);
    void writeConfig(origin, next).catch(() => undefined);
  };

  const saveAuth = (auth: AuthConfig, nextEndpoint?: string): void => {
    const savedEndpoint = nextEndpoint?.trim() || undefined;
    endpointRef.current = savedEndpoint ?? props.endpoint;
    persist({
      protocol: state.protocol,
      auth,
      force: true,
      agentCardUrl: config?.agentCardUrl,
      endpoint: savedEndpoint,
      updatedAt: Date.now(),
    });
    transportRef.current = undefined;
    dispatch({ type: "closeAuth" });
    if (lastInput.current) void send(lastInput.current);
    else if (typeof location !== "undefined") location.reload();
  };

  const changeProtocol = (protocol: Protocol): void => {
    dispatch({ type: "setProtocol", protocol });
    transportRef.current?.abort();
    transportRef.current = undefined;
    persist({
      protocol,
      auth: config?.auth ?? { type: "none" },
      force: true,
      agentCardUrl: config?.agentCardUrl,
      endpoint: config?.endpoint,
      updatedAt: Date.now(),
    });
  };

  const reset = (): void => {
    transportRef.current?.abort();
    transportRef.current = undefined;
    sessionRef.current?.reset();
    sessionRef.current = undefined;
    setSurfaces([]);
    dispatch({ type: "setSurfaces", surfaceIds: [] });
    dispatch({ type: "clearError" });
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
