import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { utils, write } from "@e965/xlsx";
import DocumentPreview from "./DocumentPreview";

const docxMocks = vi.hoisted(() => ({
  renderAsync: vi.fn(),
}));
vi.mock("docx-preview", () => ({
  renderAsync: docxMocks.renderAsync,
}));

describe("DocumentPreview", () => {
  it("shows loading state and closes on request", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <DocumentPreview
        fileName="report.pdf"
        onClose={onClose}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Pages preview: report.pdf" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Preparing page preview");
    await user.click(screen.getByRole("button", { name: "Close document preview" }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renders DOCX page previews in the preview panel", async () => {
    docxMocks.renderAsync.mockImplementation(
      async (_data: Blob | ArrayBuffer | Uint8Array, container: HTMLElement) => {
        container.textContent = "Rendered Word page";
      },
    );
    const data = new Blob(["docx data"], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    render(
      <DocumentPreview
        fileName="report.docx"
        data={data}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByText("Rendered Word page")).toBeInTheDocument();
    expect(docxMocks.renderAsync).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      expect.any(HTMLElement),
      undefined,
      expect.objectContaining({
        breakPages: true,
        ignoreLastRenderedPageBreak: false,
        renderAltChunks: false,
        useBase64URL: true,
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
  });

  it("renders Excel worksheets and allows switching between sheets", async () => {
    const user = userEvent.setup();
    const workbook = utils.book_new();
    utils.book_append_sheet(
      workbook,
      utils.aoa_to_sheet([["Revenue", "Cost"], ["$100", "$50"]]),
      "Summary",
    );
    utils.book_append_sheet(
      workbook,
      utils.aoa_to_sheet([["Month"], ["January"]]),
      "Q1",
    );
    const data = new Blob(
      [write(workbook, { bookType: "xlsx", type: "array" })],
      {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    );

    render(
      <DocumentPreview
        fileName="report.xlsx"
        data={data}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByText("$100")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Q1" }));

    expect(screen.getByText("January")).toBeInTheDocument();
    expect(screen.queryByText("$100")).not.toBeInTheDocument();
  });
});
