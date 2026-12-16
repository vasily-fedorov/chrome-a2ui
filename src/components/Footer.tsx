import React from "react";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Spinner";
import { Textarea } from "./ui/Textarea";

export interface FooterProps {
  disabled: boolean;
  onSend(text: string): void;
}

export function Footer({ disabled, onSend }: FooterProps): React.ReactElement {
  const [text, setText] = React.useState("");

  const submit = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value);
    setText("");
  };

  return React.createElement(
    "footer",
    { className: "flex items-end gap-2 border-t border-[var(--a2ui-color-border)] px-4 py-2" },
    React.createElement(Textarea, {
      value: text,
      rows: 2,
      placeholder: "Сообщение агенту…",
      "data-a2ui-input": "1",
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setText(event.target.value),
      onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          submit();
        }
      },
    }),
    React.createElement(
      Button,
      { onClick: submit, disabled, "data-action": "send" },
      disabled ? React.createElement(Spinner, { className: "h-3 w-3" }) : null,
      disabled ? "Ждём ответ…" : "Отправить",
    ),
  );
}
