import type { FilePortProtocol, LibraryFileDTO } from "../../pacts";

import { ZodFileParser } from "./zod";

export class BrowserFilePort extends ZodFileParser implements FilePortProtocol {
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
