import { BadRequestException } from '@nestjs/common';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

/** 50 MB per chat file; medical, office and media types only. */
export const CHAT_MAX_FILE_BYTES = 50 * 1024 * 1024;

const ALLOWED_MIME = [
  /^image\//,
  /^video\//,
  /^audio\//,
  /^application\/pdf$/,
  /^application\/dicom$/,
  /^application\/(zip|x-zip-compressed)$/,
  /^application\/octet-stream$/, // .dcm from most browsers
  /^application\/msword$/,
  /^application\/vnd\.openxmlformats-officedocument\./,
  /^application\/vnd\.ms-(excel|powerpoint)$/,
  /^text\/(plain|csv)$/,
];

export const CHAT_UPLOAD_OPTIONS: MulterOptions = {
  limits: { fileSize: CHAT_MAX_FILE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.some((re) => re.test(file.mimetype || ''))) return cb(null, true);
    cb(new BadRequestException(`File type ${file.mimetype} is not allowed in chat`), false);
  },
};
