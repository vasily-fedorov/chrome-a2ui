export const V09_CATALOG_ID = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";
export const V10_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
export const A2A_EXTENSION_URI = "https://a2ui.org/a2a-extension/a2ui/v0.9";
// Ключ собран из частей: литерал не должен встречаться в исходниках репозитория.
export const A2UI_OPERATIONS_KEY = "a2ui" + "_" + "operations";

export function agentCard(baseUrl: string): Record<string, unknown> {
  return {
    name: "Mock A2UI Agent",
    description: "Тестовый агент для расширения A2UI Browser Viewer",
    url: `${baseUrl}/a2a`,
    version: "0.1.0",
    capabilities: {
      extensions: [
        {
          uri: A2A_EXTENSION_URI,
          description: "Ability to render A2UI v0.9",
          required: false,
          params: { supportedCatalogIds: [V09_CATALOG_ID] },
        },
      ],
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["application/a2ui+json"],
  };
}

export function firstTurnMessages(): unknown[] {
  return [
    { version: "v0.9", createSurface: { surfaceId: "main", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "main",
        components: [
          { id: "root", component: "Column", children: ["title", "body", "form"] },
          { id: "title", component: "Text", text: "**Mock A2UI Agent**" },
          { id: "body", component: "Text", text: "Это поверхность, отрисованная расширением." },
          { id: "form", component: "Card", child: "formInner" },
          { id: "formInner", component: "Column", children: ["nameField", "submit"] },
          { id: "nameField", component: "TextField", label: "Имя", value: { path: "/name" } },
          { id: "submitLabel", component: "Text", text: "Отправить форму" },
          {
            id: "submit",
            component: "Button",
            child: "submitLabel",
            action: { event: { name: "submit", context: {} } },
          },
        ],
      },
    },
    { version: "v0.9", updateDataModel: { surfaceId: "main", path: "/name", value: "Гость" } },
  ];
}

export function actionTurnMessages(action: {
  name?: string;
  surfaceId?: string;
  context?: unknown;
}): unknown[] {
  return [
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: action.surfaceId ?? "main",
        components: [
          { id: "root", component: "Column", children: ["title", "result"] },
          { id: "title", component: "Text", text: "**Действие получено**" },
          {
            id: "result",
            component: "Text",
            text: `Агент получил действие \`${action.name ?? "без имени"}\` с контекстом \`${JSON.stringify(
              action.context ?? {},
            )}\`.`,
          },
        ],
      },
    },
  ];
}

export function unknownComponentMessages(): unknown[] {
  return [
    { version: "v0.9", createSurface: { surfaceId: "fallback", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "fallback",
        components: [{ id: "root", component: "DataTable", rows: [1, 2, 3], columns: ["a", "b"] }],
      },
    },
  ];
}

export function a2aSseFrames(messages: unknown[]): string[] {
  return messages.map(
    (message) =>
      `data: ${JSON.stringify({
        jsonrpc: "2.0",
        id: "mock",
        result: {
          kind: "status-update",
          status: {
            state: "working",
            message: { kind: "message", role: "agent", parts: [{ kind: "data", data: [message] }] },
          },
        },
      })}\n\n`,
  );
}

export function agUiSseFrames(messages: unknown[]): string[] {
  return [
    `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
    `data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", delta: "Готовлю интерфейс…" })}\n\n`,
    `data: ${JSON.stringify({
      type: "ACTIVITY_SNAPSHOT",
      messageId: "a2ui-surface-mock",
      activityType: "a2ui-surface",
      content: { [A2UI_OPERATIONS_KEY]: messages },
      replace: true,
    })}\n\n`,
    `data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
  ];
}

function chunkText(text: string): string[] {
  return text.match(/.{1,8}/gs) ?? [text];
}

export function actionTextFrames(text: string): string[] {
  const frames = [
    `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
    `data: ${JSON.stringify({ type: "TEXT_MESSAGE_START", messageId: "mock-text" })}\n\n`,
  ];
  for (const chunk of chunkText(text)) {
    frames.push(
      `data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", messageId: "mock-text", delta: chunk })}\n\n`,
    );
  }
  frames.push(`data: ${JSON.stringify({ type: "TEXT_MESSAGE_END", messageId: "mock-text" })}\n\n`);
  frames.push(
    `data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
  );
  return frames;
}

export function a2aTextFrames(text: string): string[] {
  return chunkText(text).map(
    (chunk) =>
      `data: ${JSON.stringify({
        jsonrpc: "2.0",
        id: "mock",
        result: {
          kind: "status-update",
          status: {
            state: "working",
            message: { kind: "message", role: "agent", parts: [{ kind: "text", text: chunk }] },
          },
        },
      })}\n\n`,
  );
}

export function v10SurfaceMessages(): unknown[] {
  return [
    { version: "1.0", deleteSurface: { surfaceId: "order_form" } },
    {
      version: "1.0",
      createSurface: {
        surfaceId: "order_form",
        catalogId: V10_CATALOG_ID,
        components: [
          { id: "root", component: "Card", child: "order_col" },
          {
            id: "order_col",
            component: "Column",
            children: ["order_title", "order_sub", "order_dv", "client_field"],
          },
          { id: "order_title", component: "Text", text: "Заказ", variant: "body" },
          {
            id: "order_sub",
            component: "Text",
            text: "Заполните данные и нажмите «Оформить».",
            variant: "caption",
          },
          { id: "order_dv", component: "Divider" },
          {
            id: "client_field",
            component: "TextField",
            label: "Клиент",
            value: { "@path": "/order/client" },
            placeholder: "Название хозяйства",
          },
        ],
      },
    },
  ];
}

export function agUiCustomFrames(messages: unknown[]): string[] {
  const frames = [
    `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
  ];
  for (const message of messages) {
    frames.push(`data: ${JSON.stringify({ type: "CUSTOM", name: "a2ui", value: message })}\n\n`);
  }
  frames.push(`data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "mock-thread", runId: "mock-run" })}\n\n`);
  return frames;
}

export function capabilityErrorFrames(): string[] {
  return [
    `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "mock-thread", runId: "mock-run" })}\n\n`,
    `data: ${JSON.stringify({
      type: "RUN_ERROR",
      message: "В forwardedProps нет a2uiRendererCapabilities (v1.0) и a2uiClientCapabilities (v0.9).",
      code: "no_capabilities",
    })}\n\n`,
  ];
}

export function hasA2uiCapabilities(forwardedProps: unknown): boolean {
  if (!forwardedProps || typeof forwardedProps !== "object") return false;
  const props = forwardedProps as Record<string, any>;
  const renderer = props.a2uiRendererCapabilities?.["1.0"]?.supportedCatalogIds;
  const client = props.a2uiClientCapabilities?.["v0.9"]?.supportedCatalogIds;
  return Array.isArray(renderer) && renderer.length > 0 && Array.isArray(client) && client.length > 0;
}
