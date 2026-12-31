import type { ExampleLibraryProtocol, LibraryFileDTO } from "../../pacts/library";

import { ZodFileParser } from "../file/zod";

/** The example library as a file of the app. The browser fetches it only when a person asks for it. */
export class BundledExampleLibrary implements ExampleLibraryProtocol {
  async load(): Promise<LibraryFileDTO> {
    const { default: text } = await import("./library.technologia.json?raw");
    return new ZodFileParser().parse(text);
  }
}
