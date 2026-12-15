import { expect, test } from "bun:test";
import { A2uiSession } from "../../src/a2ui/session";
import { CATALOG_IDS, KNOWN_TYPES, V09_CATALOG_ID, V10_CATALOG_ID } from "../../src/a2ui/catalogs";

const V08 = "https://a2ui.org/specification/v0_8/standard_catalog_definition.json";
const V10 = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

function makeSession() {
  const actions: any[] = [];
  const errors: any[] = [];
  const session = new A2uiSession({ onAction: (a) => actions.push(a), onError: (e) => errors.push(e) });
  return { session, actions, errors };
}

test("идентификаторы каталогов соответствуют трём версиям", () => {
  expect(CATALOG_IDS).toContain(V09_CATALOG_ID);
  expect(CATALOG_IDS).toContain(V08);
  expect(CATALOG_IDS).toContain(V10);
  expect(V09_CATALOG_ID).toBe("https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json");
});

test("известны все 18 базовых типов", () => {
  const types = [
    "Row", "Column", "List", "Card", "Tabs", "Modal", "Divider",
    "Text", "Image", "Icon", "Video", "AudioPlayer",
    "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput", "Button",
  ];
  for (const type of types) expect(KNOWN_TYPES.has(type)).toBe(true);
});

test("v0.9: поверхность и компоненты появляются", () => {
  const { session, errors } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "s1",
        components: [
          { id: "root", component: "Column", children: ["title"] },
          { id: "title", component: "Text", text: "Привет" },
        ],
      },
    },
  ]);
  const surfaces = session.surfaces();
  expect(surfaces).toHaveLength(1);
  expect(errors).toHaveLength(0);
  expect([...surfaces[0]!.componentsModel.componentsMap.keys()]).toEqual(["root", "title"]);
});

test("v0.8: legacy-сообщения принимаются тем же процессором", () => {
  const { session, errors } = makeSession();
  session.ingest([
    { beginRendering: { surfaceId: "s8", root: "root", catalogId: V08 } },
    {
      surfaceUpdate: {
        surfaceId: "s8",
        components: [{ id: "root", component: { Text: { text: { literalString: "старое" } } } }],
      },
    },
  ]);
  expect(session.surfaces()).toHaveLength(1);
  expect(errors).toHaveLength(0);
});

test("v1.0: компоненты прямо в createSurface", () => {
  const { session, errors } = makeSession();
  session.ingest([
    {
      version: "1.0",
      createSurface: {
        surfaceId: "s10",
        catalogId: V10,
        components: [{ id: "root", component: "Text", text: "новое" }],
      },
    },
  ]);
  expect(session.surfaces()).toHaveLength(1);
  expect(errors).toHaveLength(0);
});

test("dispatchAction доходит до onAction", async () => {
  const { session, actions } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "s1",
        components: [
          { id: "root", component: "Button", child: "label", action: { event: { name: "go", context: { n: 1 } } } },
          { id: "label", component: "Text", text: "Жми" },
        ],
      },
    },
  ]);
  const surface = session.surfaces()[0]!;
  await surface.dispatchAction({ name: "go", context: { n: 1 } }, "root");
  expect(actions).toHaveLength(1);
  expect(actions[0].name).toBe("go");
  expect(actions[0].surfaceId).toBe("s1");
  expect(actions[0].sourceComponentId).toBe("root");
  expect(actions[0].context).toEqual({ n: 1 });
  expect(actions[0].protocolVersion).toBe("v0.9");
});

test("deleteSurface убирает поверхность", () => {
  const { session } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    { version: "v0.9", deleteSurface: { surfaceId: "s1" } },
  ]);
  expect(session.surfaces()).toHaveLength(0);
});

test("reset очищает поверхности", () => {
  const { session } = makeSession();
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } }]);
  expect(session.surfaces()).toHaveLength(1);
  session.reset();
  expect(session.surfaces()).toHaveLength(0);
});

test("capabilities объявляют каталоги v1.0, v0.9.1 и v0.9", () => {
  const { session } = makeSession();
  const caps = session.capabilities() as any;
  expect(caps["v0.9"].supportedCatalogIds).toContain(V09_CATALOG_ID);
  expect(caps["v0.9.1"].supportedCatalogIds).toContain(V09_CATALOG_ID);
  expect(caps["1.0"].supportedCatalogIds).toContain(V10_CATALOG_ID);
});

test("невалидное сообщение не роняет сессию", () => {
  const { session, errors } = makeSession();
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "bad" } }]);
  expect(errors.length).toBeGreaterThan(0);
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "ok", catalogId: V09_CATALOG_ID } }]);
  expect(session.surfaces()).toHaveLength(1);
});
