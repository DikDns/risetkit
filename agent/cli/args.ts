export type FlagValue = string | boolean;

export type ParsedCliArgs = {
  positionals: string[];
  flags: Map<string, FlagValue[]>;
};

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

const GLOBAL_BOOLEAN_FLAGS = new Set(["json", "md", "help"]);

export function parseCliArgs(
  argv: readonly string[],
  booleanFlags: ReadonlySet<string> = new Set(),
): ParsedCliArgs {
  const positionals: string[] = [];
  const flags = new Map<string, FlagValue[]>();
  const addFlag = (name: string, value: FlagValue) => {
    const existing = flags.get(name) ?? [];
    existing.push(value);
    flags.set(name, existing);
  };

  let stopFlags = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;

    if (stopFlags) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      stopFlags = true;
      continue;
    }

    if (token === "-h") {
      addFlag("help", true);
      continue;
    }

    if (!token.startsWith("--") || token.length <= 2) {
      positionals.push(token);
      continue;
    }

    const eqIndex = token.indexOf("=");
    if (eqIndex !== -1) {
      const rawName = token.slice(2, eqIndex);
      const rawValue = token.slice(eqIndex + 1);
      if (rawName.startsWith("no-") && rawValue === "") {
        addFlag(rawName.slice(3), false);
      } else if (
        (GLOBAL_BOOLEAN_FLAGS.has(rawName) || booleanFlags.has(rawName)) &&
        (rawValue === "true" || rawValue === "false")
      ) {
        addFlag(rawName, rawValue === "true");
      } else {
        addFlag(rawName, rawValue);
      }
      continue;
    }

    const rawName = token.slice(2);
    if (rawName.startsWith("no-")) {
      const baseName = rawName.slice(3);
      if (GLOBAL_BOOLEAN_FLAGS.has(baseName) || booleanFlags.has(baseName)) {
        addFlag(baseName, false);
        continue;
      }
    }

    if (GLOBAL_BOOLEAN_FLAGS.has(rawName) || booleanFlags.has(rawName)) {
      addFlag(rawName, true);
      continue;
    }

    const next = argv[index + 1];
    if (next === undefined) {
      throw new CliUsageError(`Missing value for flag --${rawName}.`);
    }
    addFlag(rawName, next);
    index += 1;
  }

  return { positionals, flags };
}

function getAllFlagValues(parsed: ParsedCliArgs, names: readonly string[]): FlagValue[] {
  const results: FlagValue[] = [];
  for (const name of names) {
    const values = parsed.flags.get(name);
    if (values) results.push(...values);
  }
  return results;
}

export function hasFlag(parsed: ParsedCliArgs, ...names: string[]): boolean {
  return getAllFlagValues(parsed, names).length > 0;
}

export function getStringFlag(parsed: ParsedCliArgs, ...names: string[]): string | undefined {
  const values = getAllFlagValues(parsed, names);
  const last = values[values.length - 1];
  if (last === undefined) return undefined;
  if (typeof last !== "string") {
    throw new CliUsageError(`Flag --${names[0]} requires a string value.`);
  }
  return last;
}

export function getRequiredStringFlag(parsed: ParsedCliArgs, ...names: string[]): string {
  const value = getStringFlag(parsed, ...names);
  if (value === undefined || value.trim().length === 0) {
    throw new CliUsageError(`Missing required flag --${names[0]}.`);
  }
  return value;
}

export function getBooleanFlag(parsed: ParsedCliArgs, ...names: string[]): boolean | undefined {
  const values = getAllFlagValues(parsed, names);
  const last = values[values.length - 1];
  if (last === undefined) return undefined;
  if (typeof last === "boolean") return last;
  if (last === "true" || last === "1") return true;
  if (last === "false" || last === "0") return false;
  throw new CliUsageError(`Flag --${names[0]} expects a boolean value (true or false).`);
}

export function getNumberFlag(parsed: ParsedCliArgs, ...names: string[]): number | undefined {
  const raw = getStringFlag(parsed, ...names);
  if (raw === undefined) return undefined;
  const parsedNumber = Number(raw);
  if (!Number.isFinite(parsedNumber)) {
    throw new CliUsageError(`Flag --${names[0]} must be a valid number.`);
  }
  return parsedNumber;
}

export function getRepeatedStringFlag(parsed: ParsedCliArgs, ...names: string[]): string[] | undefined {
  const values = getAllFlagValues(parsed, names);
  if (values.length === 0) return undefined;
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") {
      throw new CliUsageError(`Flag --${names[0]} requires a string value.`);
    }
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      result.push(trimmed);
    }
  }
  return result;
}

export function getCsvFlag(parsed: ParsedCliArgs, ...names: string[]): string[] | undefined {
  const values = getAllFlagValues(parsed, names);
  if (values.length === 0) return undefined;
  const items: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") {
      throw new CliUsageError(`Flag --${names[0]} requires a comma-separated string value.`);
    }
    for (const part of value.split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0) items.push(trimmed);
    }
  }
  return items;
}

export function getJsonFlag<T>(parsed: ParsedCliArgs, ...names: string[]): T | undefined {
  const raw = getStringFlag(parsed, ...names);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "invalid JSON";
    throw new CliUsageError(`Invalid JSON for --${names[0]}: ${reason}`);
  }
}

export function assertEnumValue<T extends string>(
  value: string,
  allowed: readonly T[],
  flagName: string,
): T {
  if ((allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new CliUsageError(`Invalid value "${value}" for ${flagName}. Expected one of: ${allowed.join(", ")}.`);
}
