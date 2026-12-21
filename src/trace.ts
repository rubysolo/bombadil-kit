import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** A run directory's trace: Bombadil's compressed binary, screenshots inside (0.8 on). */
export const TRACE_FILE = 'trace.bin';

/** One state of a trace, as `bombadil trace --json` prints its metadata. */
export interface TraceRow {
  index: number;
  /** Microseconds since the epoch. */
  timestamp: number;
  action: unknown;
  /** `screenshot` is the image's format ("jpeg"), or null when the state has none. */
  state: { url: string; screenshot?: string | null };
  snapshots?: { name: string | null; value: unknown }[];
  violations: { name: string; violation: unknown }[];
}

/**
 * How a run ended, when it ended without a state after its last action: the
 * trace's end record (Bombadil 0.8.1 on, antithesishq/bombadil#496). `kind`
 * is Bombadil's: stalled, time_limit, interrupted, failed (with a `message`:
 * "the page under test crashed (…)", say), or one this kit doesn't know yet.
 */
export interface TraceEnd {
  kind: string;
  message?: string;
  /** The last action, which no state followed; null when there was none. */
  action: unknown;
}

/** A `bombadil trace --json` end record, as the kit keeps it. */
export const traceEnd = (record: { action?: unknown; error?: { kind?: unknown; message?: unknown } }): TraceEnd => ({
  kind: typeof record.error?.kind === 'string' ? record.error.kind : 'unknown',
  ...(typeof record.error?.message === 'string' ? { message: record.error.message } : {}),
  action: record.action ?? null,
});

/**
 * The seam between the kit and a trace file. `bombadilTrace` reads one with
 * `bombadil trace`; tests hand the report a fake.
 */
export interface TraceReader {
  /**
   * Every state, in order. `onEnd` hears how the run ended, once the states
   * are read, when the trace says (traces from 0.8.0 never do).
   */
  states(file: string, onEnd?: (end: TraceEnd) => void): Iterable<TraceRow>;
  /** Writes these states' screenshots into `dir`: index → file, for those that have one. */
  screenshots(file: string, dir: string, indices: readonly number[]): Map<number, string>;
}

/** The project's Bombadil, else the one on PATH. */
export const bombadilBin = (root: string): string => {
  const local = join(root, 'node_modules/.bin/bombadil');
  return existsSync(local) ? local : 'bombadil';
};

type StateLine = { index: number; metadata: Omit<TraceRow, 'index'>; screenshot_file?: string | null };
type EndLine = { action?: unknown; error: { kind?: unknown; message?: unknown } };

const isEnd = (l: StateLine | EndLine): l is EndLine => 'error' in l && !('metadata' in l);

const parse = (out: string): (StateLine | EndLine)[] => out.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));

/**
 * `bombadil trace --json` lines, parsed: the states in range, then the end
 * record when the range runs past the last state and the trace has one. A
 * range starting past the last state is an error to Bombadil, but the end
 * record is printed before it: that much comes back.
 */
const traceJson = (bin: string, args: string[]): { states: StateLine[]; end?: EndLine } => {
  let lines: (StateLine | EndLine)[];
  try {
    lines = parse(execFileSync(bin, ['trace', '--json', ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (e) {
    const stderr = String((e as { stderr?: unknown }).stderr ?? '');
    if (!/no state \d+ in a trace of \d+ states?/.test(stderr)) {
      throw new Error(`bombadil trace ${args.join(' ')} failed: ${stderr.trim() || (e as Error).message}`);
    }
    lines = parse(String((e as { stdout?: unknown }).stdout ?? ''));
  }
  const end = lines.find(isEnd);
  return { states: lines.filter((l): l is StateLine => !isEnd(l)), ...(end ? { end } : {}) };
};

/**
 * Reads traces with Bombadil at `bin`, `chunk` states per `bombadil trace`
 * call: a long run decodes to hundreds of MB of JSON, more than one string
 * should hold.
 */
export const bombadilTrace = (bin: string, chunk = 1000): TraceReader => ({
  *states(file, onEnd) {
    for (let lo = 0; ; lo += chunk) {
      const { states, end } = traceJson(bin, ['--state', `${lo}..${lo + chunk}`, file]);
      for (const l of states) yield { index: l.index, ...l.metadata };
      if (states.length < chunk) {
        if (end) onEnd?.(traceEnd(end));
        return;
      }
    }
  },

  screenshots(file, dir, indices) {
    const files = new Map<number, string>();
    if (indices.length === 0) return files;
    mkdirSync(dir, { recursive: true });
    // One call for the span; Bombadil leaves a file already there as it is.
    const lo = Math.min(...indices);
    const hi = Math.max(...indices) + 1;
    const want = new Set(indices);
    for (const l of traceJson(bin, ['--state', `${lo}..${hi}`, '--screenshots', dir, file]).states) {
      if (want.has(l.index) && l.screenshot_file) files.set(l.index, l.screenshot_file);
    }
    return files;
  },
});
