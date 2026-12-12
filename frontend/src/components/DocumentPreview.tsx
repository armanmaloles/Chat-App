import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

type DocumentPreviewProps = {
  fileName: string;
  data?: Blob;
  onClose: () => void;
};

type PagePreview = {
  pageNumber: number;
  imageUrl: string;
};

type SpreadsheetSheet = {
  name: string;
  rows: string[][];
  isTruncated: boolean;
};

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const spreadsheetMimeTypes = new Set([
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const MAX_SPREADSHEET_PREVIEW_ROWS = 500;
const MAX_SPREADSHEET_PREVIEW_COLUMNS = 40;

const getColumnLabel = (columnIndex: number) => {
  let index = columnIndex + 1;
  let label = "";
  while (index > 0) {
    index -= 1;
    label = String.fromCharCode(65 + (index % 26)) + label;
    index = Math.floor(index / 26);
  }
  return label;
};

const DocumentPreview = ({ fileName, data, onClose }: DocumentPreviewProps) => {
  const [pages, setPages] = useState<PagePreview[]>([]);
  const [spreadsheetSheets, setSpreadsheetSheets] = useState<SpreadsheetSheet[]>([]);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const docxPagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!data) return () => {
      cancelled = true;
    };

    if (spreadsheetMimeTypes.has(data.type)) {
      const renderSpreadsheet = async () => {
        try {
          const bytes = await data.arrayBuffer();
          if (cancelled) return;
          const { read, utils } = await import("@e965/xlsx");
          const workbook = read(bytes, { type: "array", cellDates: true });
          const sheets = workbook.SheetNames.map((name) => {
            const rows = utils.sheet_to_json<unknown[]>(
              workbook.Sheets[name],
              { header: 1, raw: false, defval: "" },
            );
            const isTruncated =
              rows.length > MAX_SPREADSHEET_PREVIEW_ROWS ||
              rows.some((row) => row.length > MAX_SPREADSHEET_PREVIEW_COLUMNS);

            return {
              name,
              rows: rows
                .slice(0, MAX_SPREADSHEET_PREVIEW_ROWS)
                .map((row) =>
                  row
                    .slice(0, MAX_SPREADSHEET_PREVIEW_COLUMNS)
                    .map((value) => String(value ?? "")),
                ),
              isTruncated,
            };
          });
          if (!sheets.length) throw new Error("Workbook contains no sheets");
          if (cancelled) return;
          setSpreadsheetSheets(sheets);
          setActiveSheetIndex(0);
        } catch (renderError) {
          if (!cancelled) {
            console.error("Failed to render spreadsheet preview", renderError);
            setError("This spreadsheet could not be previewed.");
          }
        } finally {
          if (!cancelled) setIsLoading(false);
        }
      };

      void renderSpreadsheet();
      return () => {
        cancelled = true;
      };
    }

    if (data.type === DOCX_MIME_TYPE) {
      const container = docxPagesRef.current;
      const renderDocxPages = async () => {
        try {
          if (!container) throw new Error("Unable to render the Word document");
          const bytes = await data.arrayBuffer();
          if (cancelled) return;
          const { renderAsync } = await import("docx-preview");
          await renderAsync(bytes, container, undefined, {
            breakPages: true,
            ignoreLastRenderedPageBreak: false,
            renderAltChunks: false,
            useBase64URL: true,
          });
          if (!cancelled) setIsLoading(false);
        } catch (renderError) {
          if (!cancelled) {
            console.error("Failed to render DOCX preview", renderError);
            setError("This document could not be previewed.");
            setIsLoading(false);
          }
        }
      };

      void renderDocxPages();
      return () => {
        cancelled = true;
        container?.replaceChildren();
      };
    }

    let loadingTask: ReturnType<typeof getDocument> | undefined;

    const renderPages = async () => {
      try {
        const pdfData = await data.arrayBuffer();
        if (cancelled) return;
        loadingTask = getDocument({ data: pdfData });
        const document = await loadingTask.promise;
        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
          if (cancelled) return;
          const page = await document.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1.25 });
          const canvas = window.document.createElement("canvas");
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Unable to render a document page");

          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          if (cancelled) return;

          setPages((current) => [
            ...current,
            {
              pageNumber,
              imageUrl: canvas.toDataURL("image/jpeg", 0.88),
            },
          ]);
          page.cleanup();
        }
      } catch (renderError) {
        if (!cancelled) {
          console.error("Failed to render document preview", renderError);
          setError("This document could not be previewed.");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void renderPages();
    return () => {
      cancelled = true;
      if (loadingTask) void loadingTask.destroy();
    };
  }, [data]);

  const activeSheet = spreadsheetSheets[activeSheetIndex];
  const columnCount = activeSheet
    ? Math.max(...activeSheet.rows.map((row) => row.length), 0)
    : 0;

  return (
    <div
      className="document-preview"
      role="dialog"
      aria-modal="true"
      aria-label={`Pages preview: ${fileName}`}
    >
      <button
        type="button"
        className="document-preview__backdrop"
        aria-label="Dismiss document preview"
        onClick={onClose}
      />
      <header className="document-preview__toolbar">
        <strong>{fileName}</strong>
        <button
          type="button"
          className="document-preview__close"
          aria-label="Close document preview"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="document-preview__pages">
        {isLoading && <p role="status">Preparing page preview…</p>}
        {error && <p role="alert">{error}</p>}
        {data?.type === DOCX_MIME_TYPE ? (
          <div className="document-preview__docx-pages" ref={docxPagesRef} />
        ) : data && spreadsheetMimeTypes.has(data.type) ? (
          activeSheet && (
            <section className="document-preview__spreadsheet" aria-label="Spreadsheet preview">
              <div className="document-preview__sheet-tabs" role="tablist" aria-label="Worksheets">
                {spreadsheetSheets.map((sheet, index) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={index === activeSheetIndex}
                    key={sheet.name}
                    onClick={() => setActiveSheetIndex(index)}
                  >
                    {sheet.name}
                  </button>
                ))}
              </div>
              <div className="document-preview__spreadsheet-table">
                <table>
                  <thead>
                    <tr>
                      <th aria-label="Row numbers" />
                      {Array.from({ length: columnCount }, (_, columnIndex) => (
                        <th key={columnIndex} scope="col">
                          {getColumnLabel(columnIndex)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeSheet.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        <th scope="row">{rowIndex + 1}</th>
                        {Array.from({ length: columnCount }, (_, columnIndex) => (
                          <td key={columnIndex}>{row[columnIndex] ?? ""}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {activeSheet.isTruncated && (
                <p className="document-preview__spreadsheet-note">
                  Preview limited to the first {MAX_SPREADSHEET_PREVIEW_ROWS} rows and{" "}
                  {MAX_SPREADSHEET_PREVIEW_COLUMNS} columns.
                </p>
              )}
            </section>
          )
        ) : (
          pages.map((page) => (
            <figure className="document-preview__page" key={page.pageNumber}>
              <img src={page.imageUrl} alt={`Page ${page.pageNumber} of ${fileName}`} />
              <figcaption>Page {page.pageNumber}</figcaption>
            </figure>
          ))
        )}
      </div>
    </div>
  );
};

export default DocumentPreview;
