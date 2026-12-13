import type { RendererCapabilities } from "../a2ui/catalogs";

/**
 * Возможности рендерера под двумя ключами сразу: `a2uiRendererCapabilities` —
 * по спеке v1.0, `a2uiClientCapabilities` — по v0.9. Агенты читают тот ключ,
 * который знают, и без записи для своей версии отказывают в рендере
 * (проверено на живом агенте: `RUN_ERROR / no_capabilities`). Возможности нужны
 * в каждом ходе, включая ход с действием: спека v1.0 делает их областью одного
 * сообщения, поэтому их отсутствие отзывает A2UI.
 */
export function capabilityMetadata(
  capabilities: RendererCapabilities,
): Record<string, unknown> {
  return {
    a2uiRendererCapabilities: { "1.0": capabilities["1.0"] },
    a2uiClientCapabilities: { "v0.9": capabilities["v0.9"] },
  };
}
