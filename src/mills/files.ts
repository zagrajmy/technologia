import { FILE_VERSION, type LibraryDTO, type LibraryFileDTO } from "../pacts/library";
import { type LibraryCopyDTO } from "../pacts/saved";

/** The export file of library content. Every file the app writes starts here. */
export function fileOf(content: Omit<LibraryFileDTO, "version">): LibraryFileDTO {
  return { version: FILE_VERSION, ...content };
}

/** The library as an export file and its name. */
export function copyOf({ meta, ...library }: LibraryDTO): LibraryCopyDTO {
  const { merged: _, ...content } = library;
  return { name: meta.name, file: fileOf(content) };
}
