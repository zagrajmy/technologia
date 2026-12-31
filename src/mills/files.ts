import { FILE_VERSION, type LibraryDTO, type LibraryFileDTO } from "../pacts/library";
import { type LibraryCopyDTO } from "../pacts/saved";

/**
 * The export file of library content. Every file the app writes starts here.
 * A file holds no data that a merged node keeps under its reference.
 */
export function fileOf(content: Omit<LibraryFileDTO, "version">): LibraryFileDTO {
  const categories = Object.fromEntries(
    Object.entries(content.categories).map(([categoryId, category]) => [
      categoryId,
      {
        ...category,
        nodes: Object.fromEntries(
          Object.entries(category.nodes).map(([nodeId, node]) => {
            if (!("ref" in node)) return [nodeId, node];
            const { kept: _, ...reference } = node;
            return [nodeId, reference];
          }),
        ),
      },
    ]),
  );
  return { version: FILE_VERSION, ...content, categories };
}

/** The library as an export file and its name. */
export function copyOf({ meta, ...content }: LibraryDTO): LibraryCopyDTO {
  return { name: meta.name, file: fileOf(content) };
}
