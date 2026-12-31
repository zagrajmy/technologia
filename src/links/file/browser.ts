import type { ChosenFileDTO, FilePortProtocol, LibraryFileDTO } from "../../pacts/library";

import { ZodFileParser } from "./zod";

export class BrowserFilePort extends ZodFileParser implements FilePortProtocol {
  choose(): Promise<ChosenFileDTO | null> {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.hidden = true;
      input.addEventListener("cancel", () => {
        input.remove();
        resolve(null);
      });
      input.addEventListener("change", () => {
        input.remove();
        const file = input.files?.[0];
        if (!file) return resolve(null);
        file.text().then((text) => resolve({ name: file.name, text }), reject);
      });
      // Safari on iOS reports the chosen file only for a field that is in the page.
      document.body.append(input);
      input.click();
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
