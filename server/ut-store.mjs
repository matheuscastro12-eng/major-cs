// Contas da Arena em disco. Dezesseis arquivos JSON pela primeira letra do id: uma partida regrava um ou dois deles,
// não a base inteira. Cada arquivo é escrito ao lado e trocado por rename, então uma queda nunca deixa arquivo pela metade.
// Um processo por pasta: não há trava entre servidores.
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import { join } from 'node:path';

const SHARDS = [...'0123456789abcdef'];

export class AccountStore {
  /** Sem dir, tudo fica só na memória e some ao reiniciar. */
  constructor({ dir, saveDelayMs, isValid }) {
    Object.assign(this, { dir, saveDelayMs });
    this.accounts = new Map();
    this.dirty = new Set();
    this.timer = null;
    this.writing = Promise.resolve();
    this.lastError = null;
    if (dir) this.load(isValid);
  }

  file(shard) {
    return join(this.dir, `arena-${shard}.json`);
  }

  load(isValid) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    for (const shard of SHARDS) {
      let raw;
      try {
        raw = readFileSync(this.file(shard), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        // Sem permissão ou disco com defeito: subir vazio gravaria por cima de contas boas.
        throw error;
      }
      try {
        const { version, accounts } = JSON.parse(raw);
        if (version !== 1 || !Array.isArray(accounts)) throw new Error('formato desconhecido');
        for (const account of accounts) if (isValid(account)) this.accounts.set(account.id, account);
      } catch (error) {
        // Guarda o arquivo ruim para conferência e segue com os outros.
        const aside = `${this.file(shard)}.corrompido-${Date.now()}`;
        renameSync(this.file(shard), aside);
        console.error(`[ut-server] ${error.message}: arquivo guardado em ${aside}`);
      }
    }
  }

  get size() {
    return this.accounts.size;
  }

  get(id) {
    return this.accounts.get(id);
  }

  values() {
    return this.accounts.values();
  }

  /** Grava a conta nova ou alterada daqui a pouco, junto com as outras mudanças. */
  save(account) {
    this.accounts.set(account.id, account);
    this.touch(account.id);
  }

  delete(id) {
    if (this.accounts.delete(id)) this.touch(id);
  }

  touch(id) {
    if (!this.dir) return;
    this.dirty.add(id[0]);
    this.timer ??= setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.saveDelayMs);
  }

  /** Grava o que mudou. Uma gravação por vez, na ordem. */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    this.writing = this.writing.then(async () => {
      for (const shard of [...this.dirty]) {
        // Sai da lista antes: o que mudar durante a escrita entra de novo.
        this.dirty.delete(shard);
        try {
          await this.write(shard);
          this.lastError = null;
        } catch (error) {
          this.dirty.add(shard);
          this.lastError = error.message;
          console.error('[ut-server] não gravou as contas', error);
        }
      }
    });
    return this.writing;
  }

  /** Falhou antes? O próximo ciclo de limpeza tenta de novo, mesmo sem mudança nova. */
  retry() {
    if (this.dirty.size && !this.timer) void this.flush();
  }

  async write(shard) {
    const accounts = [...this.accounts.values()].filter((a) => a.id[0] === shard);
    const temp = `${this.file(shard)}.tmp`;
    const handle = await open(temp, 'w', 0o600);
    try {
      await handle.writeFile(JSON.stringify({ version: 1, accounts }));
      // Sem isto o rename pode chegar ao disco antes do conteúdo.
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, this.file(shard));
  }
}
