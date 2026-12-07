import { ALLOWED_UPLOAD_EXTENSIONS, isModel3dExtension, maxUploadBytes, maxUploadLabel } from './upload-rules';

describe('upload rules', () => {
  it('accepts 3D scans next to the usual documents', () => {
    for (const ext of ['stl', 'ply', 'obj', 'pdf', 'zip', 'dcm']) expect(ALLOWED_UPLOAD_EXTENSIONS).toContain(ext);
    for (const ext of ['exe', 'html', 'svg', 'js', '']) expect(ALLOWED_UPLOAD_EXTENSIONS).not.toContain(ext);
  });

  it('gives DICOM zips 500 MB, 3D scans 200 MB and the rest 50 MB', () => {
    expect(maxUploadLabel('zip')).toBe('500MB');
    expect(maxUploadLabel('STL')).toBe('200MB');
    expect(maxUploadLabel('ply')).toBe('200MB');
    expect(maxUploadLabel('pdf')).toBe('50MB');
    expect(maxUploadBytes('')).toBe(50 * 1024 * 1024);
  });

  it('tells 3D scans apart', () => {
    expect(isModel3dExtension('Obj')).toBe(true);
    expect(isModel3dExtension('png')).toBe(false);
  });
});
