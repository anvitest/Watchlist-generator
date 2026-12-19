// Responsibility: render queued upload status; next, refine its reusable item presentation.
export type UploadQueueItem = {
  id: string;
  name: string;
  previewUrl: string;
  status: "queued" | "uploading" | "complete" | "error";
  progress: number;
  errorMessage?: string;
};

type UploadQueueProps = {
  items: UploadQueueItem[];
  onRemove?: (id: string) => void;
};

export function UploadQueue({ items, onRemove }: UploadQueueProps) {
  if (items.length === 0) return null;

  return (
    <ul className="ui-upload-queue" aria-label="Image uploads">
      {items.map((item) => (
        <li className="ui-upload-item" key={item.id}>
          <img
            className="ui-upload-item__preview"
            src={item.previewUrl}
            alt=""
          />

          <div className="ui-upload-item__details">
            <div className="ui-upload-item__heading">
              <span title={item.name}>{item.name}</span>
              {onRemove && (
                <button
                  className="ui-text-button"
                  type="button"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove ${item.name}`}
                >
                  Remove
                </button>
              )}
            </div>

            <progress
              className="ui-progress"
              value={item.progress}
              max={100}
              aria-label={`${item.name}: ${item.status}`}
            />

            <small aria-live="polite">
              {item.status === "error"
                ? item.errorMessage ?? "Upload failed"
                : item.status === "complete"
                  ? "Uploaded"
                  : item.status === "uploading"
                    ? `Uploading ${item.progress}%`
                    : "Waiting to upload"}
            </small>
          </div>
        </li>
      ))}
    </ul>
  );
}