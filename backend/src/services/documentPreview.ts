import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";

const supportedExtensions = new Set([
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".csv",
]);
const MAX_PREVIEW_PDF_SIZE = 50 * 1024 * 1024;
const CONVERSION_TIMEOUT_MS = 30_000;

export const convertDocumentToPdf = async (
  fileBuffer: Buffer,
  fileName: string,
) => {
  const extension = extname(fileName).toLowerCase();
  if (!supportedExtensions.has(extension)) {
    throw new Error("Unsupported document format for preview");
  }

  const workingDirectory = await mkdtemp(join(tmpdir(), "chat-document-preview-"));
  const profileDirectory = join(workingDirectory, "profile");
  const sourcePath = join(workingDirectory, `source${extension}`);
  const pdfPath = join(workingDirectory, "source.pdf");

  try {
    await mkdir(profileDirectory);
    await writeFile(sourcePath, fileBuffer, { mode: 0o600 });

    await new Promise<void>((resolve, reject) => {
      const process = spawn(
        "soffice",
        [
          `-env:UserInstallation=${pathToFileURL(profileDirectory).href}`,
          "--headless",
          "--norestore",
          "--nodefault",
          "--nolockcheck",
          "--convert-to",
          "pdf",
          "--outdir",
          workingDirectory,
          sourcePath,
        ],
        { stdio: "ignore" },
      );
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve();
      };
      const timeout = setTimeout(() => {
        process.kill("SIGKILL");
        finish(new Error("Document preview conversion timed out"));
      }, CONVERSION_TIMEOUT_MS);

      process.once("error", (error) => finish(error));
      process.once("close", (code) => {
        if (code === 0) finish();
        else finish(new Error(`Document preview conversion failed (${code})`));
      });
    });

    const pdfStats = await stat(pdfPath);
    if (pdfStats.size > MAX_PREVIEW_PDF_SIZE) {
      throw new Error("Document preview is too large");
    }

    const pdfBuffer = await readFile(pdfPath);
    if (pdfBuffer.subarray(0, 5).toString() !== "%PDF-") {
      throw new Error("Document preview conversion produced an invalid PDF");
    }
    return pdfBuffer;
  } finally {
    await rm(workingDirectory, { recursive: true, force: true });
  }
};
