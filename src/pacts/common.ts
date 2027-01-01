export type Id = string;

/** A refusal whose message is written for the person who asked. The interface shows it as it is. */
export class RefusalError extends Error {}

/** A request whose address holds a value that the save service cannot take. */
export class AddressError extends RefusalError {}

/** The network address asked more often than one address may. */
export class TooManyRequestsError extends RefusalError {}
