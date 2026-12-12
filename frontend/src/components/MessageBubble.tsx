import { useEffect, useState } from "react";

type MessageAttachment = {
  kind: "image" | "video" | "document";
  mimeType: string;
  fileName: string;
  fileSize: number;
  dataUrl: string;
  url?: string;
  extension: string;
};

type MessageBubbleProps = {
  author: string;
  content: string;
  avatarUrl?: string | null;
  attachments?: MessageAttachment[];
  createdAt?: string;
  isOwn?: boolean;
  deleted?: boolean;
  deletedByName?: string;
  onDelete?: () => void;
  onDownloadAttachment?: (attachmentIndex: number) => void;
  onPreviewAttachment?: (attachmentIndex: number) => void;
  isSystemMessage?: boolean;
  showAuthor?: boolean;
};

const getAttachmentDownloadUrl = (source: string) => {
  if (!/^https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\//.test(source)) {
    return source;
  }
  return source.replace("/upload/", "/upload/fl_attachment/");
};

const MessageBubble = ({ author, content, avatarUrl, attachments, createdAt, isOwn = false, deleted = false, onDelete, onDownloadAttachment, onPreviewAttachment, isSystemMessage = false, showAuthor = true }: MessageBubbleProps) => {
  const [imagePreview, setImagePreview] = useState<{
    src: string;
    alt: string;
    attachmentIndex: number;
  } | null>(null);

  useEffect(() => {
    if (!imagePreview) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagePreview(null);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [imagePreview]);

  const formatBubbleTime = (dateString?: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const now = new Date();
    const isSameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    if (!isSameDay) {
      const dateLabel = date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      return `${dateLabel} ${time}`;
    }

    return time;
  };

  const avatarInitial = author?.trim()?.charAt(0)?.toUpperCase() || "?";

  const hasAttachments = attachments && attachments.length > 0;
  const onlyFileAttachment = hasAttachments && !content;

  return (
    <div className={`message-thread${isOwn ? " message-thread--own" : ""}${isSystemMessage ? " message-thread--system" : ""}`}>
      {!isSystemMessage && !isOwn && (
        <span className="message-bubble__avatar" aria-hidden="true">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" />
          ) : (
            <span>{avatarInitial}</span>
          )}
        </span>
      )}

      <div className="message-bubble__meta-column">
        {!isSystemMessage && (
          <div className="message-bubble__header">
            {!isOwn && showAuthor ? (
              <div className="message-bubble__author">
                <span>{author}</span>
              </div>
            ) : null}

            <div className="message-bubble__meta-actions">
              {isOwn && showAuthor ? (
                <span className="message-bubble__author message-bubble__author--meta">
                  {author}
                </span>
              ) : null}

              {createdAt && (
                <span className="message-bubble__time">
                  {formatBubbleTime(createdAt)}
                </span>
              )}

              {isOwn && onDelete && (
                <button
                  type="button"
                  aria-label="Delete message"
                  title="Delete message"
                  onClick={onDelete}
                  className="message-bubble__delete"
                >
                  🗑
                </button>
              )}
            </div>
          </div>
        )}

        <div className={`message-bubble ${isOwn ? "message-bubble--own" : ""} ${onlyFileAttachment ? "message-bubble--file" : ""} ${isSystemMessage ? "message-bubble--system" : ""}`}>
          <div className="message-bubble__content-wrap">
            {deleted ? (
              <div style={{ fontStyle: "italic", color: "#94a3b8" }}>
                Message deleted
              </div>
            ) : (
              content ? <div>{content}</div> : null
            )}
            {attachments && attachments.length > 0 && !deleted ? (
              <div style={{ marginTop: content ? "0.5rem" : 0, display: "grid", gap: "0.75rem" }}>
                {attachments.map((attachment, index) => (
                  <div key={`${attachment.fileName}-${index}`}>
                    {attachment.kind === "image" ? (
                      <button
                        type="button"
                        aria-label={`View larger image: ${attachment.fileName}`}
                        title="View larger image"
                        className="message-bubble__image-button"
                        onClick={() =>
                          setImagePreview({
                            src: attachment.url || attachment.dataUrl,
                            alt: attachment.fileName,
                            attachmentIndex: index,
                          })
                        }
                      >
                        <img
                          src={attachment.url || attachment.dataUrl}
                          alt={attachment.fileName}
                          className="message-bubble__media message-bubble__media--image"
                        />
                      </button>
                    ) : attachment.kind === "video" ? (
                      <video
                        src={attachment.url || attachment.dataUrl}
                        controls
                        className="message-bubble__media message-bubble__media--video"
                      />
                    ) : (
                      <div className="message-bubble__document-attachment">
                        <a
                          href={getAttachmentDownloadUrl(attachment.url || attachment.dataUrl)}
                          download={attachment.fileName}
                          className={`message-bubble__attachment${isOwn ? " message-bubble__attachment--own" : ""}`}
                          aria-label={`Download ${attachment.fileName}`}
                          onClick={onDownloadAttachment ? (event) => {
                            event.preventDefault();
                            onDownloadAttachment(index);
                          } : undefined}
                        >
                          <strong>{attachment.fileName}</strong>
                          <span>{attachment.extension.toUpperCase()} • {(attachment.fileSize / 1024).toFixed(1)} KB</span>
                        </a>
                        {onPreviewAttachment && (
                          <button
                            type="button"
                            className="message-bubble__preview-action"
                            onClick={() => onPreviewAttachment(index)}
                          >
                            Preview pages
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {imagePreview && (
        <div
          className="message-image-preview"
          role="dialog"
          aria-modal="true"
          aria-label={`Image preview: ${imagePreview.alt}`}
        >
          <button
            type="button"
            className="message-image-preview__backdrop"
            aria-label="Close image preview"
            onClick={() => setImagePreview(null)}
          />
          <button
            type="button"
            className="message-image-preview__close"
            aria-label="Close preview"
            onClick={() => setImagePreview(null)}
          >
            ×
          </button>
          <a
            href={getAttachmentDownloadUrl(imagePreview.src)}
            download={imagePreview.alt}
            className="message-image-preview__download"
            aria-label={`Download ${imagePreview.alt}`}
            onClick={onDownloadAttachment ? (event) => {
              event.preventDefault();
              onDownloadAttachment(imagePreview.attachmentIndex);
            } : undefined}
          >
            Download
          </a>
          <img
            src={imagePreview.src}
            alt={imagePreview.alt}
            className="message-image-preview__image"
          />
        </div>
      )}
    </div>
  );
};

export default MessageBubble;
