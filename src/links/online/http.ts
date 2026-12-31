import * as z from "zod";

import { type Id } from "../../pacts/common";
import { InvalidFileError, type LibraryFileDTO } from "../../pacts/library";
import { NotLoggedInError } from "../../pacts/owners";
import {
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewsError,
  type LibraryCopyDTO,
  type ListedLibraryDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
} from "../../pacts/saved";
import { fileSchema } from "../file/zod";
import { saveService, type Call, type Refusals } from "../service/http";

const ref = { id: z.string(), name: z.string(), revision: z.string() };
const listSchema = z.object({
  libraries: z.array(z.object({ ...ref, view: z.string().nullable() })),
});
const viewLinkSchema = z.object({ view: z.string() });
const viewedSchema = z.object({ name: z.string(), file: fileSchema }).nullable();
const savedSchema = z.object({ revision: z.string() });
const librarySchema = z.object({ ...ref, file: fileSchema }).nullable();

const REFUSALS: Refusals = {
  400: InvalidFileError,
  401: NotLoggedInError,
  404: NotSavedError,
  409: StaleCopyError,
  413: SaveLimitError,
  429: TooManyViewsError,
};

const libraryPath = (id: Id) => `/api/libraries/${encodeURIComponent(id)}`;

export class HttpSavedLibraries implements SavedLibrariesGatewayProtocol {
  readonly #call: Call;

  constructor(request: typeof fetch = (...call) => fetch(...call)) {
    this.#call = saveService(request, REFUSALS);
  }

  async list(): Promise<ListedLibraryDTO[]> {
    return listSchema.parse(await this.#call("GET", "/api/libraries")).libraries;
  }

  async save(id: Id, name: string, seen: string | null, file: LibraryFileDTO): Promise<string> {
    const query = new URLSearchParams({ name, ...(seen !== null && { seen }) });
    return savedSchema.parse(await this.#call("PUT", `${libraryPath(id)}?${query}`, file)).revision;
  }

  async load(id: Id): Promise<SavedLibraryDTO | null> {
    return librarySchema.parse(await this.#call("GET", libraryPath(id)));
  }

  async delete(id: Id): Promise<void> {
    await this.#call("DELETE", libraryPath(id));
  }

  async openView(id: Id): Promise<string> {
    return viewLinkSchema.parse(await this.#call("PUT", `${libraryPath(id)}/view`)).view;
  }

  async closeView(id: Id): Promise<void> {
    await this.#call("DELETE", `${libraryPath(id)}/view`);
  }

  async view(token: string): Promise<LibraryCopyDTO | null> {
    return viewedSchema.parse(await this.#call("GET", `/api/views/${encodeURIComponent(token)}`));
  }
}
