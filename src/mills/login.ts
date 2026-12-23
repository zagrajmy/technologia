import type { LoginServiceProtocol, LoginStateDTO, OwnerDTO, OwnerGatewayProtocol } from "../pacts";

export class LoginService implements LoginServiceProtocol {
  readonly #gateway: OwnerGatewayProtocol;
  readonly #listeners = new Set<() => void>();
  #state: LoginStateDTO = { available: false, owner: null };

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

  async create(): Promise<void> {
    const owner = await this.#gateway.create();
    if (owner) this.#show(owner);
  }

  async login(): Promise<void> {
    const owner = await this.#gateway.login();
    if (owner) this.#show(owner);
  }

  async logout(): Promise<void> {
    await this.#gateway.logout();
    this.#show(null);
  }

  #show(owner: OwnerDTO | null): void {
    this.#state = { available: true, owner };
    for (const listener of this.#listeners) listener();
  }
}
