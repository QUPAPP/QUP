"use client";

import { type ChangeEvent, useState } from "react";

import { countText, FILES } from "@/lib/format";

import { Icon } from "./icon";

/**
 * A file input in Arabic. The browser's own control speaks the browser's
 * language ("Choose File · No file chosen"); this keeps the native input for
 * keyboard and screen readers, hides it, and shows the choice in Arabic.
 */
export function FilePicker({
  id,
  accept,
  multiple = false,
  onChange,
}: {
  id: string;
  accept: string;
  multiple?: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  return (
    <div className="file-picker">
      <input
        id={id}
        type="file"
        className="file-picker__input"
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const files = event.target.files;
          const first = files?.[0]?.name ?? null;
          setName(files && files.length > 1 ? countText(files.length, FILES) : first);
          onChange(event);
        }}
      />
      <label htmlFor={id} className="btn btn--ghost btn--small file-picker__button">
        <Icon name="layers" /> {multiple ? "اختر الملفات" : "اختر ملفًا"}
      </label>
      <bdi className={name ? "file-picker__name" : "file-picker__name muted"}>
        {name ?? "لم تختر ملفًا بعد"}
      </bdi>
    </div>
  );
}
