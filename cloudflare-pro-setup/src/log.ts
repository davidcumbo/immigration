/** Console output. Colour only on a terminal, and never when NO_COLOR is set (https://no-color.org). */
const useColor = process.stdout.isTTY === true && !process.env.NO_COLOR;
const paint = (code: string) => (text: string) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

export const color = {
  green: paint('32'),
  red: paint('31'),
  cyan: paint('36'),
  bold: paint('1'),
  dim: paint('2'),
};

export const log = {
  title: (text: string) => console.log(`\n${color.bold(text)}`),
  step: (label: string, text: string) => console.log(`\n${color.bold(`▶ ${label}`)} ${text}`),
  ok: (text: string) => console.log(`  ${color.green('✓')} ${text}`),
  change: (text: string) => console.log(`  ${color.cyan('~')} ${text}`),
  info: (text: string) => console.log(`  ${color.dim('·')} ${text}`),
  warn: (text: string) => console.log(`  ${color.cyan('!')} ${text}`),
  error: (text: string) => console.error(`  ${color.red('✖')} ${text}`),
  detail: (text: string) => console.log(color.dim(`      ${text}`)),
};

/** Compact, stable rendering of a setting value for diffs. */
export const show = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));
