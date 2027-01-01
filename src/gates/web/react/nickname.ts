type Words = readonly [string, ...string[]];

const ADJECTIVES: Words = [
  "amber",
  "bold",
  "brave",
  "bright",
  "calm",
  "clever",
  "dusty",
  "eager",
  "gentle",
  "golden",
  "happy",
  "jolly",
  "keen",
  "lucky",
  "mellow",
  "nimble",
  "quiet",
  "rapid",
  "silver",
  "witty",
];
const ANIMALS: Words = [
  "badger",
  "beaver",
  "crane",
  "falcon",
  "ferret",
  "gecko",
  "heron",
  "ibex",
  "lynx",
  "marten",
  "newt",
  "otter",
  "owl",
  "panda",
  "raven",
  "robin",
  "stoat",
  "tapir",
  "walrus",
  "wombat",
];
/** A suggestion ends in a number below this one. */
const NUMBERS = 1000;

/** A nickname to offer, such as `calm-otter-7`. `random` gives numbers from 0 up to 1, as `Math.random` does. */
export function suggestNickname(random: () => number = Math.random): string {
  const pick = (words: Words): string => words[Math.floor(random() * words.length)] ?? words[0];
  return `${pick(ADJECTIVES)}-${pick(ANIMALS)}-${Math.floor(random() * NUMBERS)}`;
}
