import { expect, test } from "bun:test";
import { preprocessMessages } from "../../src/a2ui/fallback";

const KNOWN = new Set(["Row", "Column", "Text", "Card", "Button"]);

function prep(messages: unknown[], used: string[] = []) {
  return preprocessMessages(messages, { knownTypes: KNOWN, usedIds: new Set(used) }) as any[];
}

test("известный тип не меняется", () => {
  const out = prep([
    {
      version: "v0.9",
      updateComponents: { surfaceId: "s", components: [{ id: "root", component: "Text", text: "hi" }] },
    },
  ]);
  expect(out[0].updateComponents.components).toEqual([{ id: "root", component: "Text", text: "hi" }]);
});

test("неизвестный тип заменяется поддеревом Card/Column/Text", () => {
  const out = prep([
    {
      version: "v0.9",
      updateComponents: { surfaceId: "s", components: [{ id: "x", component: "DataTable", rows: [1, 2] }] },
    },
  ]);
  const components = out[0].updateComponents.components;
  expect(components).toHaveLength(4);
  expect(components[0]).toEqual({ id: "x", component: "Card", child: "x__inner" });
  expect(components[1]).toEqual({ id: "x__inner", component: "Column", children: ["x__title", "x__json"] });
  expect(components[2].id).toBe("x__title");
  expect(components[2].component).toBe("Text");
  expect(components[2].text).toContain("DataTable");
  expect(components[3].id).toBe("x__json");
  expect(components[3].text).toContain("```json");
  expect(components[3].text).toContain("rows");
});

test("исходные свойства попадают в JSON-блок", () => {
  const out = prep([
    {
      version: "v0.9",
      updateComponents: { surfaceId: "s", components: [{ id: "x", component: "Chart", series: [3, 4] }] },
    },
  ]);
  const json = out[0].updateComponents.components.find((c: any) => c.id === "x__json");
  expect(json.text).toContain("Chart");
  expect(json.text).toContain("series");
  expect(json.text).toContain("3");
});

test("занятый id наращивает суффикс у всего поддерева", () => {
  const out = prep(
    [{ version: "v0.9", updateComponents: { surfaceId: "s", components: [{ id: "x", component: "Nope" }] } }],
    ["x__inner"],
  );
  const ids = out[0].updateComponents.components.map((c: any) => c.id);
  expect(ids).toEqual(["x", "x__inner__2", "x__title__2", "x__json__2"]);
});

test("v1.0: createSurface.components тоже обрабатывается", () => {
  const out = prep([
    { version: "1.0", createSurface: { surfaceId: "s", components: [{ id: "x", component: "DataTable" }] } },
  ]);
  expect(out[0].createSurface.components).toHaveLength(4);
  expect(out[0].createSurface.components[0].component).toBe("Card");
});

test("v0.8: вложенная форма распознаётся и остаётся вложенной", () => {
  const out = prep([
    {
      surfaceUpdate: {
        surfaceId: "s",
        components: [
          { id: "x", component: { Card: { child: "keep" } } },
          { id: "keep", component: { Text: { text: { literalString: "ok" } } } },
          { id: "y", component: { DataTable: { rows: [1] } } },
        ],
      },
    },
  ]);
  const components = out[0].surfaceUpdate.components;
  const inner = components.find((c: any) => c.id === "y__inner");
  const title = components.find((c: any) => c.id === "y__title");
  expect(components.find((c: any) => c.id === "y")).toEqual({ id: "y", component: { Card: { child: "y__inner" } } });
  expect(inner.component.Column.children).toEqual({ explicitList: ["y__title", "y__json"] });
  expect(typeof title.component.Text.text.literalString).toBe("string");
  expect(components).toHaveLength(6);
});

test("сообщение без компонентов не ломает проход", () => {
  const out = prep([{ createSurface: { surfaceId: "s" } }]);
  expect(out[0].createSurface.surfaceId).toBe("s");
});

test("сообщения без компонентов возвращаются как есть", () => {
  const out = prep([{ version: "v0.9", deleteSurface: { surfaceId: "s" } }]);
  expect(out[0]).toEqual({ version: "v0.9", deleteSurface: { surfaceId: "s" } });
});
