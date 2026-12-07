/**
 * What a medical document upload may be: one list for the controller (checked
 * while the request streams in) and the service (checked again before storing).
 */
export const MODEL3D_EXTENSIONS = ['stl', 'ply', 'obj'] as const;

export const ALLOWED_UPLOAD_EXTENSIONS: readonly string[] = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'dicom',
  'dcm',
  'tiff',
  'tif',
  'doc',
  'docx',
  'zip',
  ...MODEL3D_EXTENSIONS,
];

const MB = 1024 * 1024;

/**
 * Largest file accepted for an extension: DICOM studies (zip) 500 MB, 3D scans
 * (intraoral STL / PLY, often 20-100 MB) 200 MB, anything else 50 MB.
 */
export function maxUploadBytes(ext: string): number {
  const e = (ext || '').toLowerCase();
  if (e === 'zip') return 500 * MB;
  if ((MODEL3D_EXTENSIONS as readonly string[]).includes(e)) return 200 * MB;
  return 50 * MB;
}

/** The limit as people read it, for error messages ("200MB"). */
export const maxUploadLabel = (ext: string) => `${Math.round(maxUploadBytes(ext) / MB)}MB`;

export const isModel3dExtension = (ext: string) => (MODEL3D_EXTENSIONS as readonly string[]).includes((ext || '').toLowerCase());
