/**
 * Reads files and folders from a drop event. Folders are flattened: every
 * PDF inside a dropped folder (including subfolders) belongs to that folder.
 */
export interface DroppedFolder {
  name: string;
  files: File[];
}

export interface Dropped {
  files: File[];
  folders: DroppedFolder[];
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((res, rej) => entry.file(res, rej));

function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const out: FileSystemEntry[] = [];
  return new Promise((res, rej) => {
    const next = () =>
      reader.readEntries((batch) => {
        if (!batch.length) return res(out);
        out.push(...batch);
        next();
      }, rej);
    next();
  });
}

async function collect(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) return [await fileOf(entry as FileSystemFileEntry)];
  if (!entry.isDirectory) return [];
  const children = await readAll(entry as FileSystemDirectoryEntry);
  return (await Promise.all(children.map(collect))).flat();
}

export async function readDrop(dt: DataTransfer): Promise<Dropped> {
  // Entries must be taken synchronously; the DataTransfer is cleared after the event.
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return { files: [...dt.files], folders: [] };
  const files: File[] = [];
  const folders: DroppedFolder[] = [];
  for (const entry of entries) {
    if (entry.isDirectory) folders.push({ name: entry.name, files: await collect(entry) });
    else files.push(...(await collect(entry)));
  }
  return { files, folders };
}

/** Groups files picked with a folder input by their top-level folder name. */
export function groupByTopFolder(files: File[]): DroppedFolder[] {
  const map = new Map<string, File[]>();
  for (const f of files) {
    const top = (f.webkitRelativePath || f.name).split("/")[0] || "Folder";
    map.set(top, [...(map.get(top) ?? []), f]);
  }
  return [...map.entries()].map(([name, list]) => ({ name, files: list }));
}
