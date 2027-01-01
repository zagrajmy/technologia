import {
  PasskeyError,
  StaleLoginError,
  type LoginStateDTO,
  type OwnerAccessDTO,
  type OwnerDTO,
  type OwnerGatewayProtocol,
  type LoginServiceProtocol,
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
    return this.#fresh(() => this.#gateway.addPasskey(label));
  }

  labelPasskey(id: string, label: string): Promise<void> {
    return this.#gateway.labelPasskey(id, label);
  }

  removePasskey(id: string): Promise<void> {
    return this.#fresh(() => this.#gateway.removePasskey(id));
  }

  newCodes(): Promise<string[]> {
    return this.#fresh(() => this.#gateway.newCodes());
  }

  endOtherLogins(): Promise<void> {
    return this.#gateway.endOtherLogins();
  }

  setNickname(nickname: string): Promise<void> {
    return this.#gateway.setNickname(nickname);
  }

  async logout(): Promise<void> {
    await this.#gateway.logout();
    this.#show(null);
  }

  /** Makes a change that needs a fresh login. After the refusal of a stale login, it logs in again and tries once more. */
  async #fresh<Result>(change: () => Promise<Result>): Promise<Result> {
    try {
      return await change();
    } catch (stale) {
      if (!(stale instanceof StaleLoginError)) throw stale;
      const before = this.#state?.owner?.id;
      const owner = await this.#gateway.login();
      // The person closed the prompt. The refusal tells them how to go on.
      if (!owner) throw stale;
      if (owner.id !== before) {
        this.#show(owner);
        throw new PasskeyError(
          "This passkey belongs to another person. That person is now logged in.",
        );
      }
      return change();
    }
  }

  #show(owner: OwnerDTO | null): void {
    this.#state = { owner };
    for (const listener of this.#listeners) listener();
  }
}
