// Responsibility: provide the shared image file picker; next, refine its reusable interaction API.
import { useRef, useState } from "react";

type ImageDropzoneProps = {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
};

export function ImageDropzone({
  onFiles,
  accept = "image/jpeg,image/png,image/webp",
  multiple = true,
  disabled = false,
}: ImageDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  function addFiles(fileList: FileList | null) {
    if (fileList) onFiles(Array.from(fileList));
  }

  return (
    <div
      className={`ui-dropzone ${isDragging ? "ui-dropzone--active" : ""}`}
      aria-disabled={disabled}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        if (!disabled) addFiles(event.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        className="ui-visually-hidden"
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          addFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />

      <div className="ui-dropzone__content">
        <strong>Drop images here</strong>
        <span>or choose files from your device</span>
        <button
          className="ui-button"
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          Choose images
        </button>
        <small>JPEG, PNG, or WebP</small>
      </div>
    </div>
  );
}