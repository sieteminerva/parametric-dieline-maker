import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import { readdir } from "fs/promises";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";

interface ListRecursiveOptions {
  includes?: string[];
  excludes?: string[];
  _result?: string[]; // Internal parameter untuk menghemat RAM saat rekursi
}

export class FileSystemPath {
  private value: string[];
  private _cachedNormalized: string = '';

  constructor(...value: string[]) {
    this.value = value.map(p => String(p));
  }

  // Jaminan Cache O(1) agar regex replacement tidak lemot di dalam loop
  get normalized(): string {
    if (!this._cachedNormalized) {
      this._cachedNormalized = join(...this.value).replace(/\\/g, "/");
    }
    return this._cachedNormalized;
  }

  // 1. METODE RANTAI (Chaining): Mengembalikan objek baru agar bisa disambung lagi
  join(...args: string[]): FileSystemPath {
    return new FileSystemPath(this.normalized, ...args);
  }

  // 2. METODE PENUTUP (Terminal): Langsung mengembalikan 'string' asli untuk Node.js
  resolve(): string {
    return resolve(this.normalized).replace(/\\/g, "/");
  }

  relativeTo(root: string): string {
    return relative(root, this.normalized).replace(/\\/g, "/");
  }

  escape(): string {
    return this.normalized.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
  }

  // Penjaga kompatibilitas jika dipaksa masuk ke template literals
  toString(): string {
    return this.normalized;
  }

  valueOf(): string {
    return this.normalized;
  }
}



export class FileSystem {
  static fromMeta(metaUrl: string, ...paths: string[]): string {
    // 1. Konversi URL module (file:///...) menjadi path sistem operasi biasa
    const currentDir = dirname(fileURLToPath(metaUrl));

    // 2. Gabungkan dengan sub-path yang diminta dan normalkan slashes-nya
    return join(currentDir, ...paths).replace(/\\/g, "/");
  }

  static normalize(...path: string[]): string {
    return join(...path).replace(/\\/g, "/");
  }

  static relative(from: string, to: string): string {
    return this.normalize(relative(from, to));
  }

  static resolve(...paths: string[]): string {
    return resolve(join(...paths)).replace(/\\/g, "/");
  }

  static regexEscape(str: string): string {
    return str.replace(/[-\\/\\^$*+?.()|[\\]{}]/g, "\\$&");
  }

  static join(...args: string[]) {
    return this.normalize(join(...args));
  }

  // Mengembalikan instance FileSystemPath baru untuk mengawali chaining
  static path(...str: string[]) {
    return new FileSystemPath(...str);
  }

  // Mengubah parameter tipe data menjadi string | FileSystemPath
  static readJson<T>(path: string | FileSystemPath): T {
    try {
      return JSON.parse(this.read(path));
    } catch (error) {
      console.error(`[FileSystem] Failed to read or parse JSON file: ${path}`);
      throw error;
    }
  }

  static writeJson(path: string | FileSystemPath, value: unknown): void {
    try {
      this.write(path, JSON.stringify(value, null, 2));
    } catch (error) {
      console.error(`[FileSystem] Failed to write JSON file: ${path}`);
      throw error;
    }
  }

  static exists(path: string | FileSystemPath): boolean {
    try {
      // String(path) otomatis mengekstrak .normalized jika berupa objek FileSystemPath
      return existsSync(resolve(String(path)));
    } catch (error) {
      console.error(`[FileSystem] Failed to check existence of path: ${path}`);
      throw error;
    }
  }

  static ensureDirectory(path: string | FileSystemPath): void {
    const pathStr = String(path);
    try {
      if (!existsSync(pathStr)) {
        mkdirSync(pathStr, { recursive: true });
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to create directory: ${pathStr}`);
      throw error;
    }
  }

  static remove(path: string | FileSystemPath): void {
    const pathStr = String(path);
    try {
      if (existsSync(pathStr)) {
        unlinkSync(pathStr);
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to remove file: ${pathStr}`);
      throw error;
    }
  }

  static removeRecursive(path: string | FileSystemPath): void {
    const pathStr = String(path);
    try {
      if (existsSync(pathStr)) {
        rmSync(pathStr, { recursive: true, force: true });
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to recursively remove path: ${pathStr}`);
      throw error;
    }
  }

  static read(path: string | FileSystemPath): string {
    const pathStr = String(path);
    try {
      return readFileSync(pathStr, "utf-8");
    } catch (error) {
      console.error(`[FileSystem] Failed to read file: ${pathStr}`);
      throw error;
    }
  }

  static write(path: string | FileSystemPath, content: string): void {
    const pathStr = String(path);
    try {
      writeFileSync(pathStr, content);
    } catch (error) {
      console.error(`[FileSystem] Failed to write file: ${pathStr}`);
      throw error;
    }
  }

  static copy(src: string | FileSystemPath, dest: string | FileSystemPath): void {
    const srcStr = String(src);
    const destStr = String(dest);
    try {
      this.ensureDirectory(dirname(destStr));
      copyFileSync(srcStr, destStr);
    } catch (error) {
      console.error(`[FileSystem] Failed to copy file from ${srcStr} to ${destStr}`);
      throw error;
    }
  }

  static move(
    src: string | FileSystemPath,
    dest: string | FileSystemPath
  ): void {
    const srcStr = String(src);
    const destStr = String(dest);
    try {
      this.ensureDirectory(dirname(destStr));

      try {
        renameSync(srcStr, destStr);
      } catch {
        // fallback for cross-device moves
        this.copy(src, dest);
        this.remove(src);
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to move file from ${srcStr} to ${destStr}`);
      throw error;
    }
  }

  static list(dir: string | FileSystemPath): string[] {
    const dirStr = String(dir);
    try {
      return readdirSync(dirStr);
    } catch (error) {
      console.error(`[FileSystem] Failed to list directory contents: ${dirStr}`);
      throw error;
    }
  }



  static listRecursive(
    dir: string | FileSystemPath,
    filter?: (path: string) => boolean,
    result: string[] = [] // Oper array yang sama ke bawah (menghemat RAM)
  ): string[] {
    const dirStr = String(dir);

    try {
      const entries = readdirSync(dirStr, { withFileTypes: true });

      for (const entry of entries) {
        const entryPath = join(dirStr, entry.name);

        if (entry.isDirectory()) {
          // Cukup teruskan array result yang sama
          this.listRecursive(entryPath, filter, result);
        } else {
          if (!filter || filter(entryPath)) {
            result.push(entryPath); // Langsung masukkan ke array utama
          }
        }
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to read directory recursively: ${dirStr}`, error);
      throw error;
    }

    return result;
  }



  static listRecursiveX(
    dir: string,
    filter?: (path: string) => boolean,
    options: ListRecursiveOptions = {}
  ): string[] {
    const dirStr = String(dir);
    const result = options._result ?? [];

    try {
      const entries = readdirSync(dirStr, { withFileTypes: true });

      for (const entry of entries) {
        // 1. Ambil path asli sistem bawaan NodeJS
        const rawPath = join(dirStr, entry.name);

        // 2. NORMALISASI SLASH: Ubah semua backslash (\) menjadi slash (/)
        // Ini memastikan pencocokan array includes/excludes Anda selalu akurat di OS mana pun
        const entryPath = this.normalize(rawPath)

        if (entry.isDirectory()) {
          this.listRecursiveX(rawPath, filter, {
            ...options,
            _result: result
          });
        } else {
          // 1. Filter kustom
          if (filter && !filter(entryPath)) continue;

          // 2. Cek Excludes
          const isExcluded = options.excludes?.some(pattern => {
            // Normalisasi pattern pencari juga agar adil
            const cleanPattern = pattern.replace(/\\/g, '/');
            return entryPath.includes(cleanPattern);
          });
          if (isExcluded) continue;

          // 3. Cek Includes
          const hasIncludes = options.includes && options.includes.length > 0;
          const isIncluded = !hasIncludes || options.includes!.some(pattern => {
            // Normalisasi pattern pencari juga agar adil
            const cleanPattern = pattern.replace(/\\/g, '/');
            return entryPath.includes(cleanPattern);
          });

          if (isIncluded) {
            // Anda bisa memasukkan 'entryPath' (format /) atau 'rawPath' (format OS asal) sesuai kebutuhan Anda
            result.push(entryPath);
          }
        }
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to read directory (listRecursiveX): ${dirStr}`, error);
      throw error;
    }

    return result;
  }

  static async * listRecursiveAsync(
    dir: string,
    filter?: (path: string) => boolean
  ): AsyncGenerator<string> {
    try {
      const entries = await readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        const entryPath = join(dir, entry.name);

        if (entry.isDirectory()) {
          // yield* meneruskan data dari sub-generator tanpa memakan memori array
          yield* this.listRecursiveAsync(entryPath, filter);
        } else {
          if (!filter || filter(entryPath)) {
            yield entryPath; // Kembalikan file satu per satu secara langsung
          }
        }
      }
    } catch (error) {
      console.error(`[FileSystem] Failed to read directory (async): ${dir}`, error);
      throw error;
    }
  }


  static clean(...path: string[]) {
    try {
      const str = join(...path).replace(/\\/g, "/");
      if (!existsSync(str)) {
        return;
      }
      console.log("[Cleaning..] ->", str);
      rmSync(str, { recursive: true, force: true });
    } catch (error) {
      console.error(`[FileSystem] Failed to clean path: ${join(...path)}`, error);
      throw error;
    }
  }
}