import * as z from "zod";

import {
  InvalidFileError,
  NotLoggedInError,
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewsError,
  type Id,
  type LibraryFileDTO,
  type ListedLibraryDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
  type ViewedLibraryDTO,
} from "../../pacts";
import { fileSchema } from "../file/zod";
import { saveService, type Call, type Refusals } from "../service/http";

const ref = { id: z.string(), name: z.string(), revision: z.string() };
const listSchema = z.object({
  libraries: z.array(z.object({ ...ref, view: z.string().nullable() })),
});
const viewLinkSchema = z.object({ view: z.string() });
const viewedSchema = z.object({ id: z.string(), name: z.string(), file: fileSchema }).nullable();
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

  async setView(id: Id, on: boolean): Promise<string | null> {
    const path = `${libraryPath(id)}/view`;
    if (on) return viewLinkSchema.parse(await this.#call("PUT", path)).view;
    await this.#call("DELETE", path);
    return null;
  }

  async view(token: string): Promise<ViewedLibraryDTO | null> {
    return viewedSchema.parse(await this.#call("GET", `/api/views/${encodeURIComponent(token)}`));
  }
}
