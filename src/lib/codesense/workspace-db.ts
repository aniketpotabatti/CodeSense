import type { FileTab } from "./types";

export type Project = { id: string; name: string; files: FileTab[]; activeFileId: string };
export type Recent = Pick<Project, "id" | "name">;
const store = "projects";
const meta = "metadata";

export function openProjects() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("codesense-workspaces", 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(Error("Close other CodeSense tabs and reload."));
    };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
      if (!db.objectStoreNames.contains(meta)) {
        const metadata = db.createObjectStore(meta);
        const cursor = request.transaction!.objectStore(store).openCursor();
        const list: Recent[] = [];
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return void metadata.put(list, "recent");
          const { id, name } = row.value;
          list.push({ id, name });
          row.continue();
        };
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function read<T>(db: IDBDatabase, table: string, key: string) {
  return new Promise<T>((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const recentProjects = (db: IDBDatabase) => read<Recent[]>(db, meta, "recent");
export const readProject = (db: IDBDatabase, id: string) => read<Project>(db, store, id);

export function writeProject(db: IDBDatabase, project: Project) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([store, meta], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore(store).put(project);
    const metadata = tx.objectStore(meta);
    const request = metadata.get("recent");
    request.onsuccess = () => {
      const { id, name } = project;
      const list: Recent[] = request.result || [];
      if (list[0]?.id !== id)
        metadata.put([{ id, name }, ...list.filter((item) => item.id !== id)], "recent");
    };
  });
}
