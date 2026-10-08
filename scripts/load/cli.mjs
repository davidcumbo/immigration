/**
 * A dependency-free `--flag value` / `--flag=value` / `--no-flag` parser with typed defaults and
 * a usage printer. Deliberately tiny: the load tools must stay plain Node with no new packages.
 */

/**
 * @typedef {object} OptionSpec
 * @property {'string' | 'number' | 'boolean' | 'list'} type
 * @property {string | number | boolean | string[] | null} [default]
 * @property {string} description
 * @property {boolean} [required]
 * @property {boolean} [repeatable]   collect every occurrence into an array (type 'string' only)
 */

/**
 * @param {string} flag  e.g. "step-seconds"
 * @returns {string}      e.g. "stepSeconds"
 */
export function camelCase(flag) {
  return flag.replace(/-([a-z0-9])/g, (_match, letter) => letter.toUpperCase());
}

/**
 * @param {string[]} argv
 * @param {Record<string, OptionSpec>} spec   keyed by flag name in kebab-case
 * @returns {{ values: Record<string, any>, unknown: string[], positional: string[] }}
 */
export function parseArgs(argv, spec) {
  /** @type {Record<string, any>} */
  const values = {};
  for (const [flag, option] of Object.entries(spec)) {
    values[camelCase(flag)] = option.repeatable ? [] : (option.default ?? null);
  }
  /** @type {string[]} */
  const unknown = [];
  /** @type {string[]} */
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    let flag = arg.slice(2);
    /** @type {string | null} */
    let raw = null;
    const eq = flag.indexOf('=');
    if (eq >= 0) {
      raw = flag.slice(eq + 1);
      flag = flag.slice(0, eq);
    }
    let negated = false;
    if (!(flag in spec) && flag.startsWith('no-') && flag.slice(3) in spec && spec[flag.slice(3)].type === 'boolean') {
      negated = true;
      flag = flag.slice(3);
    }
    const option = spec[flag];
    if (!option) {
      unknown.push(arg);
      continue;
    }
    const key = camelCase(flag);
    if (option.type === 'boolean') {
      if (raw === null) values[key] = !negated;
      else values[key] = !negated && !/^(false|0|no|off)$/i.test(raw);
      continue;
    }
    if (raw === null) {
      raw = argv[i + 1];
      if (raw === undefined || (raw.startsWith('--') && raw.length > 2)) {
        throw new Error(`--${flag} needs a value`);
      }
      i += 1;
    }
    let parsed;
    if (option.type === 'number') {
      parsed = Number(raw);
      if (!Number.isFinite(parsed)) throw new Error(`--${flag} must be a number, got "${raw}"`);
    } else if (option.type === 'list') {
      parsed = raw.split(',').map((part) => part.trim()).filter(Boolean);
    } else {
      parsed = raw;
    }
    if (option.repeatable) values[key].push(parsed);
    else values[key] = parsed;
  }

  // `--help` short-circuits validation: asking for help must never fail on a missing flag.
  const askedForHelp = spec.help?.type === 'boolean' && values.help === true;
  if (!askedForHelp) {
    for (const [flag, option] of Object.entries(spec)) {
      const key = camelCase(flag);
      if (option.required && (values[key] === null || values[key] === undefined || (option.repeatable && values[key].length === 0))) {
        throw new Error(`--${flag} is required`);
      }
    }
  }
  return { values, unknown, positional };
}

/**
 * @param {string} command
 * @param {Record<string, OptionSpec>} spec
 * @returns {string}
 */
export function usage(command, spec) {
  const lines = [`Usage: ${command} [options]`, ''];
  const width = Math.max(...Object.keys(spec).map((flag) => flag.length)) + 4;
  for (const [flag, option] of Object.entries(spec)) {
    const def = option.default === undefined || option.default === null
      ? ''
      : ` (default: ${Array.isArray(option.default) ? option.default.join(',') : String(option.default)})`;
    const req = option.required ? ' [required]' : '';
    lines.push(`  --${flag.padEnd(width)}${option.description}${def}${req}`);
  }
  return lines.join('\n');
}
