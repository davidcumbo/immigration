import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads a repository file for the tests that assert on source TEXT rather than on behaviour
 * (no component-rendering harness exists here, so properties like "this writes through the RPC,
 * never the table" are checked in the code itself).
 *
 * It normalises CRLF to LF, which is the whole reason it exists. `core.autocrlf` is true on
 * Windows and the repo has no `.gitattributes`, so a fresh checkout — a new clone, or a
 * `git worktree add` — lands CRLF on disk while the file in git is LF. Every assertion written
 * as `expect(SOURCE).toContain('catch {\n    return EMPTY_STATUS;')` then fails on a file nobody
 * touched: three did exactly that on 2026-09-19. The line ending is never what these tests are
 * about, so it is removed at the door instead of being spelled out in each expectation.
 * `.gitattributes` now asks for LF checkouts too; this keeps the suite green either way.
 *
 * The path is relative to the repository root, or already absolute — a caller that walked a
 * directory tree hands over absolute paths, and joining those onto the cwd produced a doubled
 * path that could not be opened.
 */
export function readSource(filePath: string): string {
  const full = path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath);
  return fs.readFileSync(full, 'utf8').split('\r\n').join('\n');
}
