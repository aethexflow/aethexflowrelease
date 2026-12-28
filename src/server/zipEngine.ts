import AdmZip from 'adm-zip';
import path from 'path';
import fs from 'fs';

const ALLOWED_STORAGE_PATHS = [
  path.resolve('/tmp'),
  path.resolve('./public/assets'),
  path.resolve('./dist'),
  path.resolve('.'),
];

export function isPathAllowed(targetPath: string): boolean {
  try {
    const resolved = path.resolve(targetPath);
    if (resolved.includes('..') || resolved.includes('\0')) {
      return false;
    }
    return ALLOWED_STORAGE_PATHS.some((allowed) => resolved.startsWith(allowed));
  } catch {
    return false;
  }
}

export interface ZipEntrySummary {
  entryName: string;
  isDirectory: boolean;
  size: number;
  compressedSize: number;
  fileType: string;
}

export function inspectZipBuffer(buffer: Buffer) {
  const zip = new AdmZip(buffer);
  const entries = zip.getEntries();
  const summary: ZipEntrySummary[] = entries.map((entry) => ({
    entryName: entry.entryName,
    isDirectory: entry.isDirectory,
    size: entry.header.size,
    compressedSize: entry.header.compressedSize,
    fileType: path.extname(entry.entryName) || 'unknown',
  }));

  const fileCount = entries.filter((e) => !e.isDirectory).length;
  const totalUncompressedSize = entries.reduce((acc, e) => acc + (e.isDirectory ? 0 : e.header.size), 0);

  return {
    fileCount,
    totalUncompressedSize,
    entries: summary,
  };
}

export function readZipEntryText(buffer: Buffer, entryName: string): string {
  // Zip-Slip (..) path traversal protection
  const normalizedName = String(entryName || '').replace(/\\/g, '/');
  if (
    normalizedName.includes('..') ||
    normalizedName.startsWith('/') ||
    normalizedName.includes('\0')
  ) {
    throw new Error('Path traversal detected (Zip-Slip protection enforced)');
  }

  const zip = new AdmZip(buffer);
  const entry = zip.getEntry(normalizedName);
  if (!entry) {
    throw new Error(`Entry "${normalizedName}" not found in zip archive`);
  }
  if (entry.isDirectory) {
    throw new Error(`Entry "${normalizedName}" is a directory, not a text file`);
  }

  return entry.getData().toString('utf8');
}

export function createZipArchive(
  files: Array<{ name: string; content: string | Buffer }>,
  targetPath: string
): string {
  if (!isPathAllowed(targetPath)) {
    throw new Error('Target path is outside allowedStoragePaths');
  }

  const zip = new AdmZip();
  for (const f of files) {
    const cleanName = String(f.name || '').replace(/\\/g, '/');
    if (cleanName.includes('..') || cleanName.startsWith('/') || cleanName.includes('\0')) {
      throw new Error(`Path traversal detected in file name: "${f.name}"`);
    }

    if (typeof f.content === 'string') {
      zip.addFile(cleanName, Buffer.from(f.content, 'utf8'));
    } else {
      zip.addFile(cleanName, f.content);
    }
  }

  const resolvedTarget = path.resolve(targetPath);
  const dir = path.dirname(resolvedTarget);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  zip.writeZip(resolvedTarget);
  return resolvedTarget;
}
