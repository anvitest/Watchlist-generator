import { useRef, useState, type FormEvent } from "react";

interface ImageItem {
	key: string;
	title: string;
	details: string;
	url: string;
	contentType: string;
	size: number;
	uploadedAt: string;
}

interface ImagePage {
	items: ImageItem[];
	cursor: string | null;
}

interface ApiError {
	error: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isImageItem(value: unknown): value is ImageItem {
	return (
		isRecord(value) &&
		typeof value.key === "string" &&
		typeof value.title === "string" &&
		typeof value.details === "string" &&
		typeof value.url === "string" &&
		typeof value.contentType === "string" &&
		typeof value.size === "number" &&
		typeof value.uploadedAt === "string"
	);
}

function isImagePage(value: unknown): value is ImagePage {
	return (
		isRecord(value) &&
		Array.isArray(value.items) &&
		value.items.every(isImageItem) &&
		(value.cursor === null || typeof value.cursor === "string")
	);
}

function isApiError(value: unknown): value is ApiError {
	return isRecord(value) && typeof value.error === "string";
}

function responseError(payload: unknown, fallback: string): Error {
	return new Error(isApiError(payload) ? payload.error : fallback);
}

export function AdminUpload() {
	const [uploadSecret, setUploadSecret] = useState("");
	const [items, setItems] = useState<ImageItem[]>([]);
	const [nextCursor, setNextCursor] = useState<string | null>(null);
	const [libraryLoaded, setLibraryLoaded] = useState(false);
	const [loading, setLoading] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [editingKey, setEditingKey] = useState<string | null>(null);
	const [title, setTitle] = useState("");
	const [details, setDetails] = useState("");
	const [image, setImage] = useState<File | null>(null);
	const [fileInputKey, setFileInputKey] = useState(0);
	const editorRef = useRef<HTMLFormElement>(null);

	async function loadImages(cursor: string | null = null, append = false) {
		if (!uploadSecret) {
			setError("Enter the upload secret before loading images.");
			return;
		}
		setLoading(true);
		setError("");
		setNotice("");
		const url = new URL("/api/images", window.location.origin);
		if (cursor) url.searchParams.set("cursor", cursor);
		try {
			const response = await fetch(url, {
				headers: { Authorization: `Bearer ${uploadSecret}` },
			});
			const payload: unknown = await response.json();
			if (!response.ok) {
				throw responseError(payload, "The image library could not be loaded.");
			}
			if (!isImagePage(payload)) {
				throw new Error("The image library response was not in the expected format.");
			}
			setItems((current) => {
				if (!append) return payload.items;
				const merged = new Map(current.map((item) => [item.key, item]));
				for (const item of payload.items) merged.set(item.key, item);
				return [...merged.values()];
			});
			setNextCursor(payload.cursor);
			setLibraryLoaded(true);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "The image library could not be loaded.");
		} finally {
			setLoading(false);
		}
	}

	function startNewUpload() {
		setEditingKey(null);
		setTitle("");
		setDetails("");
		setImage(null);
		setFileInputKey((key) => key + 1);
		setError("");
		setNotice("");
	}

	function startEditing(item: ImageItem) {
		setEditingKey(item.key);
		setTitle(item.title);
		setDetails(item.details);
		setImage(null);
		setFileInputKey((key) => key + 1);
		setError("");
		setNotice("");
		editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
	}

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!uploadSecret) {
			setError("Enter the upload secret.");
			return;
		}
		if (!editingKey && !image) {
			setError("Choose an image to upload.");
			return;
		}
		if (image && image.size > 5 * 1024 * 1024) {
			setError("The image must be 5 MB or smaller.");
			return;
		}

		setBusy(true);
		setError("");
		setNotice("");
		const form = new FormData();
		form.set("title", title);
		form.set("details", details);
		if (editingKey) form.set("key", editingKey);
		if (image) form.set("image", image);
		try {
			const response = await fetch("/api/images", {
				method: editingKey ? "PUT" : "POST",
				headers: { Authorization: `Bearer ${uploadSecret}` },
				body: form,
			});
			const payload: unknown = await response.json();
			if (!response.ok) {
				throw responseError(payload, "The image could not be saved.");
			}
			if (!isImageItem(payload)) {
				throw new Error("The image response was not in the expected format.");
			}
			setItems((current) => {
				if (editingKey) {
					return current.map((item) => item.key === editingKey ? payload : item);
				}
				return [payload, ...current.filter((item) => item.key !== payload.key)]
					.slice(0, 50);
			});
			startNewUpload();
			setNotice(editingKey ? "Image details updated." : "Image uploaded.");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "The image could not be saved.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<main className="admin-page">
			<header className="admin-header">
				<a className="brand" href="/">reelgood</a>
				<a className="admin-back" href="/">Back to discovery</a>
			</header>
			<section className="admin-content">
				<p className="eyebrow">ADMIN</p>
				<h1>Image manager</h1>
				<p className="admin-description">
					Browse the R2 image library, add new images, or update existing entries.
				</p>

				<div className="secret-controls">
					<label>
						<span>Upload secret</span>
						<input
							autoComplete="off"
							disabled={loading || busy}
							onChange={(event) => {
								setUploadSecret(event.currentTarget.value);
								setItems([]);
								setNextCursor(null);
								setLibraryLoaded(false);
							}}
							type="password"
							value={uploadSecret}
						/>
					</label>
					<button
						disabled={loading || busy}
						onClick={() => void loadImages()}
						type="button"
					>
						{loading ? "Loading…" : "Load image library"}
					</button>
				</div>

				<form className="upload-form" onSubmit={submit} ref={editorRef}>
					<h2>{editingKey ? "Edit image" : "Add an image"}</h2>
					<label>
						<span>Title</span>
						<input
							maxLength={120}
							onChange={(event) => setTitle(event.currentTarget.value)}
							required
							value={title}
						/>
					</label>
					<label>
						<span>Details</span>
						<textarea
							maxLength={1000}
							onChange={(event) => setDetails(event.currentTarget.value)}
							rows={3}
							value={details}
						/>
					</label>
					<label>
						<span>{editingKey ? "Replace image (optional, up to 5 MB)" : "Image (up to 5 MB)"}</span>
						<input
							accept="image/png,image/jpeg,image/webp"
							key={fileInputKey}
							onChange={(event) => setImage(event.currentTarget.files?.[0] ?? null)}
							required={!editingKey}
							type="file"
						/>
					</label>
					<div className="upload-actions">
						<button disabled={busy} type="submit">
							{busy ? "Saving…" : editingKey ? "Save changes" : "Upload image"}
						</button>
						{editingKey && (
							<button disabled={busy} onClick={startNewUpload} type="button">
								Cancel edit
							</button>
						)}
					</div>
				</form>
				{error && <p className="upload-error" role="alert">{error}</p>}
				{notice && <p className="upload-notice" role="status">{notice}</p>}

				<section className="image-library" aria-label="R2 image library">
					<div className="library-heading">
						<h2>Image library</h2>
						{libraryLoaded && <span>{items.length} loaded</span>}
					</div>
					{!libraryLoaded && (
						<p className="admin-description">Enter the upload secret and load the library.</p>
					)}
					{libraryLoaded && items.length === 0 && (
						<p className="admin-description">No image objects found in this page.</p>
					)}
					<div className="image-manager">
						{items.map((item) => (
							<article className="manager-card" key={item.key}>
								<img src={item.url} alt={item.title} loading="lazy" />
								<div className="manager-card-info">
									<h3>{item.title}</h3>
									<p>{item.details || "No details added."}</p>
									<small>{item.key}</small>
									<button
										disabled={busy}
										onClick={() => startEditing(item)}
										type="button"
									>
										Edit
									</button>
								</div>
							</article>
						))}
					</div>
					{nextCursor && (
						<button
							className="load-more"
							disabled={loading || busy}
							onClick={() => void loadImages(nextCursor, true)}
							type="button"
						>
							{loading ? "Loading…" : "Load more"}
						</button>
					)}
				</section>
			</section>
		</main>
	);
}
