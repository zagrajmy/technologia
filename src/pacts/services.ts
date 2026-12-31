import { type LibraryServiceProtocol } from "./library";
import { type LoginServiceProtocol } from "./owners";
import { type LibraryCopyDTO, type ViewedLibraryProtocol } from "./saved";
import { type WorkspaceServiceProtocol } from "./workspace";

export interface ServicesProtocol {
  workspace: WorkspaceServiceProtocol;
  library: LibraryServiceProtocol;
  login: LoginServiceProtocol;
  /** Shows the content of `copy` in a library that takes no change but a move and a change of the theme. */
  viewed(copy: LibraryCopyDTO): ViewedLibraryProtocol;
}
