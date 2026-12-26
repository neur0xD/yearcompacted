// Builds small synthetic transcripts. Never put real history in this folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yearcompacted-test-'));
const hex = (s) => crypto.createHash('sha1').update(s).digest('hex');
export const uuid = (s) => hex(s).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');

// Local time, so the expected hours and days hold in any time zone.
export const at = (day, time = '12:00:00') => new Date(`${day}T${time}`).toISOString();

export class Session {
  constructor(id, { cwd = '/w/demo', entrypoint = 'cli' } = {}) {
    this.id = uuid(id);
    this.common = { cwd, entrypoint, sessionId: this.id, version: '2.1.0' };
    this.records = [];
  }
  add(record) {
    this.records.push({ uuid: uuid(`${this.id}:${this.records.length}`), ...this.common, ...record });
    return this;
  }
  prompt(timestamp, content, extra = {}) {
    return this.add({ type: 'user', timestamp, message: { role: 'user', content }, ...extra });
  }
  reply(timestamp, blocks = [{ type: 'text', text: 'ok' }], { id, model = 'claude-opus-5-5', usage } = {}) {
    return this.add({
      type: 'assistant',
      timestamp,
      message: {
        id: id ?? `msg_${this.id}_${this.records.length}`, role: 'assistant', model, content: blocks,
        usage: usage ?? { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 },
      },
    });
  }
  tool(timestamp, name, input, { error = false, ...options } = {}) {
    const id = `toolu_${this.id}_${this.records.length}`;
    this.reply(timestamp, [{ type: 'tool_use', id, name, input }], options);
    return this.prompt(timestamp, [{ type: 'tool_result', tool_use_id: id, content: 'x', ...(error && { is_error: true }) }]);
  }
  // A fork: a new file that starts with a copy of every record so far.
  fork(id) {
    const copy = new Session(id, this.common);
    copy.common = { ...this.common, sessionId: copy.id };
    copy.records = [...this.records];
    return copy;
  }
  write(root, { project = '-w-demo', file } = {}) {
    const target = path.join(root, project, file ?? `${this.id}.jsonl`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, this.records.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return target;
  }
}
