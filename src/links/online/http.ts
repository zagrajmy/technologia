import * as z from "zod";

import { type Id } from "../../pacts/common";
import { InvalidFileError, type LibraryFileDTO } from "../../pacts/library";
import { NotLoggedInError } from "../../pacts/owners";
import {
  NotNameableError,
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewLinkRequestsError,
  ViewLinkNameError,
  type ListedLibraryDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
  type ViewedCopyDTO,
  type ViewLink,
} from "../../pacts/saved";
import { fileSchema } from "../file/zod";
import { saveService, type Call, type Refusals } from "../service/http";

const ref = { id: z.string(), name: z.string(), revision: z.string() };
const listSchema = z.object({
  libraries: z.array(
    z.object({ ...ref, viewToken: z.string().nullable(), viewName: z.string().nullable() }),
  ),
});
const viewLinkSchema = z.object({ viewToken: z.string() });
const viewedSchema = z
  .object({ name: z.string(), file: fileSchema, curator: z.string().nullable() })
  .nullable();
const savedSchema = z.object({ revision: z.string() });
const librarySchema = z.object({ ...ref, file: fileSchema }).nullable();

const REFUSALS: Refusals = {
  400: InvalidFileError,
  401: NotLoggedInError,
  403: NotNameableError,
  404: NotSavedError,
  409: StaleCopyError,
  413: SaveLimitError,
  422: ViewLinkNameError,
  429: TooManyViewLinkRequestsError,
};

const libraryPath = (id: Id) => `/api/libraries/${encodeURIComponent(id)}`;
const viewPath = (link: ViewLink) =>
  link.kind === "viewLink"
    ? `/api/views/${encodeURIComponent(link.token)}`
    : `/api/views/${encodeURIComponent(link.nickname)}/${encodeURIComponent(link.name)}`;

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

  async openViewLink(id: Id): Promise<string> {
    return viewLinkSchema.parse(await this.#call("PUT", `${libraryPath(id)}/view`)).viewToken;
  }

  async closeViewLink(id: Id): Promise<void> {
    await this.#call("DELETE", `${libraryPath(id)}/view`);
  }

  async nameViewLink(id: Id, name: string): Promise<void> {
    await this.#call("PUT", `${libraryPath(id)}/view/name?${new URLSearchParams({ name })}`);
  }

  async loadViewed(link: ViewLink): Promise<ViewedCopyDTO | null> {
    return viewedSchema.parse(await this.#call("GET", viewPath(link)));
  }
}
