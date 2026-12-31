import type {
  LoginStateDTO,
  OwnerAccessDTO,
  OwnerDTO,
  OwnerGatewayProtocol,
  LoginServiceProtocol,
} from "../pacts/owners";

export class LoginService implements LoginServiceProtocol {
  readonly #gateway: OwnerGatewayProtocol;
  readonly #listeners = new Set<() => void>();
  #state: LoginStateDTO = null;

  constructor(gateway: OwnerGatewayProtocol) {
    this.#gateway = gateway;
    gateway.current().then(
      (owner) => this.#show(owner),
      // No save service answers: the app keeps working and offers no login.
      () => {},
    );
  }

  state(): LoginStateDTO {
    return this.#state;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async create(label: string): Promise<string[] | null> {
    const created = await this.#gateway.create(label);
    if (!created) return null;
    this.#show(created.owner);
    return created.codes;
  }

  async login(): Promise<void> {
    const owner = await this.#gateway.login();
    if (owner) this.#show(owner);
  }

  async recover(code: string): Promise<void> {
    this.#show(await this.#gateway.recover(code));
  }

  access(): Promise<OwnerAccessDTO> {
    return this.#gateway.access();
  }

  addPasskey(label: string): Promise<boolean> {
    return this.#gateway.addPasskey(label);
  }

  labelPasskey(id: string, label: string): Promise<void> {
    return this.#gateway.labelPasskey(id, label);
  }

  removePasskey(id: string): Promise<void> {
    return this.#gateway.removePasskey(id);
  }

  newCodes(): Promise<string[]> {
    return this.#gateway.newCodes();
  }

  setNickname(nickname: string): Promise<string | null> {
    return this.#gateway.setNickname(nickname);
  }

  async logout(): Promise<void> {
    await this.#gateway.logout();
    this.#show(null);
  }

  #show(owner: OwnerDTO | null): void {
    this.#state = { owner };
    for (const listener of this.#listeners) listener();
  }
}
