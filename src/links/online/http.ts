import * as z from "zod";

import {
  InvalidFileError,
  NotLoggedInError,
  SaveLimitError,
  StaleCopyError,
  type Id,
  type LibraryFileDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
  type SavedLibraryRefDTO,
} from "../../pacts";
import { fileSchema } from "../file/browser";
import { ask, type Refusals } from "../login/http";

const ref = { id: z.string(), name: z.string(), revision: z.string() };
const listSchema = z.object({ libraries: z.array(z.object(ref)) });
const savedSchema = z.object({ revision: z.string() });
const librarySchema = z.object({ ...ref, file: fileSchema }).nullable();

const REFUSALS: Refusals = {
  400: InvalidFileError,
  401: NotLoggedInError,
  409: StaleCopyError,
  413: SaveLimitError,
};

const libraryPath = (id: Id) => `/api/libraries/${encodeURIComponent(id)}`;

export class HttpSavedLibraries implements SavedLibrariesGatewayProtocol {
  readonly #request: typeof fetch;

  constructor(request: typeof fetch = (...call) => fetch(...call)) {
    this.#request = request;
  }

  async list(): Promise<SavedLibraryRefDTO[]> {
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

  #call(method: string, path: string, body?: object): Promise<unknown> {
    return ask(this.#request, REFUSALS, method, path, body);
  }
}
