/**
 * Memory Management for large file attachments.
 * Prevents localStorage overflow and browser hanging by keeping large binary data out of the state.
 */

// In-memory cache for actual File objects
const FILE_OBJECT_CACHE = new Map<string, File>();

/**
 * Stores a file in the memory cache and returns a unique ID for referencing it.
 */
export function cacheFileObject(file: File): string {
  const id = `file_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  FILE_OBJECT_CACHE.set(id, file);
  return id;
}

/**
 * Retrieves a File object from the cache.
 */
export function getCachedFile(id: string): File | undefined {
  return FILE_OBJECT_CACHE.get(id);
}

/**
 * Clears a specific file or all files from cache to free up RAM.
 */
export function releaseCachedFile(id?: string) {
  if (id) {
    FILE_OBJECT_CACHE.delete(id);
  } else {
    FILE_OBJECT_CACHE.clear();
  }
}

/**
 * Converts a cached file to Base64 only when needed for an API call.
 */
export async function getCachedFileAsBase64(id: string): Promise<{ base64: string, mimeType: string } | null> {
  const file = FILE_OBJECT_CACHE.get(id);
  if (!file) return null;
  // arrayBuffer + btoa theo khúc (chạy cả trên trình duyệt lẫn môi trường kiểm thử, không cần FileReader)
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return { base64: btoa(binary), mimeType: file.type || mimeFromName(file.name) };
}

function mimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}
