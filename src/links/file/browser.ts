import type { FilePortProtocol, LibraryFileDTO } from "../../pacts";

import { ZodFileParser } from "./zod";

export class BrowserFilePort extends ZodFileParser implements FilePortProtocol {
  pick(): Promise<{ name: string; text: string } | null> {
    return new Promise((resolve, reject) => {
      // Each pick makes a new field. No component holds one, so the same file can be chosen twice
      // and the field needs no reset.
      const field = document.createElement("input");
      field.type = "file";
      field.accept = "application/json,.json";
      field.addEventListener("cancel", () => resolve(null));
      field.addEventListener("change", () => {
        const file = field.files?.[0];
        if (!file) return resolve(null);
        file.text().then((text) => resolve({ name: file.name, text }), reject);
      });
      field.click();
    });
  }

  download(filename: string, file: LibraryFileDTO): void {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
