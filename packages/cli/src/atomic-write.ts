import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';

/**
 * Write `text` to `file` so an interrupted run leaves the old contents or the
 * new ones, never half of either: the text goes to a temporary file beside the
 * target, which is then renamed over it.
 *
 * A rename replaces whatever sits at the path, so two things are carried over
 * by hand. A symlink is resolved first, so the file it points at is rewritten
 * and the link stays a link. The target's permission bits are copied to the
 * temporary file. (A hard link still ends up pointing at the old contents, and
 * ownership is the writer's: both are what any rename-based writer does.)
 *
 * On Windows a rename over a file another process holds open fails with
 * `EPERM`, `EACCES` or `EBUSY`. Then the file is written in place, as it was
 * before this helper existed, rather than failing the run.
 *
 * Throws if the file cannot be written; the temporary file is removed first.
 */
export function writeFileAtomic(file: string, text: string): void {
  let target = file;
  let mode: number | undefined;
  try {
    target = realpathSync(file);
    mode = statSync(target).mode & 0o7777;
  } catch {
    // No file there yet: create it at the given path with default permissions.
  }
  const tmp = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    // Created with the target's mode, so the umask can only narrow it: the
    // new text is never readable by more people than the old was. `wx` never
    // follows something already sitting at the temporary name.
    writeFileSync(tmp, text, {
      encoding: 'utf8',
      mode: mode ?? 0o666,
      flag: 'wx',
    });
    // Then undo the umask, so the file keeps exactly the mode it had.
    if (mode !== undefined) chmodSync(tmp, mode);
    renameSync(tmp, target);
  } catch (err) {
    rmSync(tmp, { force: true });
    if (process.platform === 'win32' && isLockError(err)) {
      writeFileSync(target, text, 'utf8');
      return;
    }
    throw err;
  }
}

function isLockError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
}
