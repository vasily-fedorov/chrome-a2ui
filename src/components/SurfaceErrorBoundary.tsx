import React from "react";

interface Props {
  surfaceId: string;
  children?: React.ReactNode;
}

interface State {
  message?: string;
}

export class SurfaceErrorBoundary extends React.Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render(): React.ReactNode {
    if (this.state.message) {
      return React.createElement(
        "div",
        {
          "data-a2ui-surface-error": this.props.surfaceId,
          className: "m-2 rounded border border-red-300 p-2 text-sm text-red-700",
        },
        `Ошибка рендера поверхности ${this.props.surfaceId}: ${this.state.message}`,
      );
    }
    return this.props.children;
  }
}
