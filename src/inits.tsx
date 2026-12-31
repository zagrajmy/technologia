import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import type { ServicesProtocol } from "./pacts/services";

import { version } from "../package.json";
import { App } from "./gates/web/react/App";
import { ServicesContext, VersionContext } from "./gates/web/react/services";
import { BundledExampleLibrary } from "./links/example/bundled";
import { BrowserFilePort } from "./links/file/browser";
import { LocalStorageLibraryIndex } from "./links/index/localstorage";
import { YjsLibraryStores } from "./links/library/yjs";
import { HttpOwnerGateway } from "./links/login/http";
import { HttpSavedLibraries } from "./links/online/http";
import { LibraryService } from "./mills/library";
import { LoginService } from "./mills/login";
import { readOnlyLibrary } from "./mills/readonly";
import { WorkspaceService } from "./mills/workspace";
import { HISTORY_PAUSE_MS, HISTORY_STEPS } from "./specs";

const signaling: string =
  import.meta.env.VITE_SIGNALING_URL ||
  `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/signaling`;

const workspace = new WorkspaceService(
  new LocalStorageLibraryIndex(),
  new YjsLibraryStores([signaling], { steps: HISTORY_STEPS, pauseMs: HISTORY_PAUSE_MS }),
  new BrowserFilePort(),
  new HttpSavedLibraries(),
  new BundledExampleLibrary(),
);
const services: ServicesProtocol = {
  workspace,
  library: new LibraryService(() => workspace.store()),
  login: new LoginService(new HttpOwnerGateway()),
  readOnly: readOnlyLibrary,
};

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");
createRoot(root).render(
  <StrictMode>
    <ServicesContext value={services}>
      <VersionContext value={version}>
        <App />
      </VersionContext>
    </ServicesContext>
  </StrictMode>,
);
