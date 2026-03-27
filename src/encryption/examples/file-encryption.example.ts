// // Example: File encryption usage in controllers

// import { 
//     Controller, 
//     Post, 
//     Get, 
//     Param, 
//     UploadedFile, 
//     UseInterceptors, 
//     Res,
//     HttpException,
//     HttpStatus,
// } from '@nestjs/common';
// import { FileInterceptor } from '@nestjs/platform-express';
// import { FileEncryptionService } from '../file-encryption.service';
// import { diskStorage } from 'multer';
// import { v4 as uuidv4 } from 'uuid';
// import * as path from 'path';
// import * as fs from 'fs/promises';
// import { Response } from 'express';

// // ============================================
// // Example 1: Medical Document Upload/Download
// // ============================================

// interface DocumentMetadata {
//     id: string;
//     encryptedPath: string;
//     originalName: string;
//     mimeType: string;
//     size: number;
//     patientId: number;
//     uploadedAt: Date;
// }

// @Controller('medical-documents')
// export class MedicalDocumentController {
//     private documentsDb: Map<string, DocumentMetadata> = new Map();

//     constructor(
//         private fileEncryptionService: FileEncryptionService,
//     ) {}

//     /**
//      * Upload and encrypt a medical document
//      */
//     @Post('upload/:patientId')
//     @UseInterceptors(
//         FileInterceptor('file', {
//             storage: diskStorage({
//                 destination: './temp-uploads',
//                 filename: (req, file, cb) => {
//                     const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
//                     cb(null, uniqueName);
//                 },
//             }),
//             limits: {
//                 fileSize: 50 * 1024 * 1024, // 50MB max
//             },
//         }),
//     )
//     async uploadDocument(
//         @Param('patientId') patientId: number,
//         @UploadedFile() file: Express.Multer.File,
//     ) {
//         try {
//             const documentId = uuidv4();
//             const encryptedPath = `./encrypted-files/${documentId}.enc`;

//             // Ensure directory exists
//             await fs.mkdir('./encrypted-files', { recursive: true });

//             // Encrypt the file
//             const metadata = await this.fileEncryptionService.encryptFile(
//                 file.path,
//                 encryptedPath,
//                 {
//                     originalName: file.originalname,
//                     mimeType: file.mimetype,
//                 },
//             );

//             // Delete temp file
//             await fs.unlink(file.path);

//             // Save metadata (in real app, save to database)
//             const docMetadata: DocumentMetadata = {
//                 id: documentId,
//                 encryptedPath,
//                 originalName: file.originalname,
//                 mimeType: file.mimetype,
//                 size: metadata.size,
//                 patientId,
//                 uploadedAt: new Date(),
//             };
//             this.documentsDb.set(documentId, docMetadata);

//             return {
//                 success: true,
//                 documentId,
//                 originalName: file.originalname,
//                 size: metadata.size,
//             };
//         } catch (error) {
//             throw new HttpException(
//                 `Failed to upload document: ${error.message}`,
//                 HttpStatus.INTERNAL_SERVER_ERROR,
//             );
//         }
//     }

//     /**
//      * Download and decrypt a medical document
//      */
//     @Get('download/:documentId')
//     async downloadDocument(
//         @Param('documentId') documentId: string,
//         @Res() res: Response,
//     ) {
//         try {
//             // Get metadata (in real app, fetch from database)
//             const metadata = this.documentsDb.get(documentId);
//             if (!metadata) {
//                 throw new HttpException('Document not found', HttpStatus.NOT_FOUND);
//             }

//             const decryptedPath = `./temp-downloads/${uuidv4()}.tmp`;

//             // Ensure directory exists
//             await fs.mkdir('./temp-downloads', { recursive: true });

//             // Decrypt the file
//             await this.fileEncryptionService.decryptFile(
//                 metadata.encryptedPath,
//                 decryptedPath,
//             );

//             // Send file to client
//             res.download(decryptedPath, metadata.originalName, async (err) => {
//                 if (err) {
//                     console.error('Download error:', err);
//                 }
//                 // Clean up temp file
//                 await fs.unlink(decryptedPath).catch(() => {});
//             });
//         } catch (error) {
//             throw new HttpException(
//                 `Failed to download document: ${error.message}`,
//                 HttpStatus.INTERNAL_SERVER_ERROR,
//             );
//         }
//     }

//     /**
//      * Get document info without downloading
//      */
//     @Get('info/:documentId')
//     async getDocumentInfo(@Param('documentId') documentId: string) {
//         const metadata = this.documentsDb.get(documentId);
//         if (!metadata) {
//             throw new HttpException('Document not found', HttpStatus.NOT_FOUND);
//         }

//         return {
//             id: metadata.id,
//             originalName: metadata.originalName,
//             mimeType: metadata.mimeType,
//             size: metadata.size,
//             uploadedAt: metadata.uploadedAt,
//         };
//     }
// }

// // ============================================
// // Example 2: Profile Picture Upload (Small Files)
// // ============================================

// @Controller('profile')
// export class ProfileController {
//     constructor(
//         private fileEncryptionService: FileEncryptionService,
//     ) {}

//     /**
//      * Upload profile picture (small file, encrypt in memory)
//      */
//     @Post('picture/:userId')
//     @UseInterceptors(
//         FileInterceptor('file', {
//             limits: {
//                 fileSize: 5 * 1024 * 1024, // 5MB max
//             },
//             fileFilter: (req, file, cb) => {
//                 // Only allow images
//                 if (!file.mimetype.startsWith('image/')) {
//                     return cb(new Error('Only image files are allowed'), false);
//                 }
//                 cb(null, true);
//             },
//         }),
//     )
//     async uploadProfilePicture(
//         @Param('userId') userId: number,
//         @UploadedFile() file: Express.Multer.File,
//     ) {
//         try {
//             // Encrypt in memory (for small files)
//             const { encrypted, metadata } = this.fileEncryptionService.encryptBuffer(
//                 file.buffer,
//                 {
//                     originalName: file.originalname,
//                     mimeType: file.mimetype,
//                 },
//             );

//             // In real app: Save to database or cloud storage
//             // await this.userRepository.update(userId, {
//             //     profilePicture: encrypted,
//             //     profilePictureMetadata: metadata,
//             // });

//             return {
//                 success: true,
//                 message: 'Profile picture uploaded and encrypted',
//             };
//         } catch (error) {
//             throw new HttpException(
//                 `Failed to upload profile picture: ${error.message}`,
//                 HttpStatus.INTERNAL_SERVER_ERROR,
//             );
//         }
//     }

//     /**
//      * Get profile picture (decrypt and serve)
//      */
//     @Get('picture/:userId')
//     async getProfilePicture(
//         @Param('userId') userId: number,
//         @Res() res: Response,
//     ) {
//         try {
//             // In real app: Fetch from database
//             // const user = await this.userRepository.findOne({ where: { id: userId } });
//             // if (!user.profilePicture) throw new Error('No profile picture');

//             // Decrypt buffer
//             // const decrypted = this.fileEncryptionService.decryptBuffer(
//             //     user.profilePicture,
//             //     user.profilePictureMetadata,
//             // );

//             // Send to client
//             // res.set({
//             //     'Content-Type': user.profilePictureMetadata.mimeType,
//             //     'Content-Length': decrypted.length,
//             // });
//             // res.send(decrypted);
//         } catch (error) {
//             throw new HttpException(
//                 `Failed to get profile picture: ${error.message}`,
//                 HttpStatus.NOT_FOUND,
//             );
//         }
//     }
// }

// // ============================================
// // Example 3: Prescription Document Management
// // ============================================

// @Controller('prescriptions')
// export class PrescriptionDocumentController {
//     constructor(
//         private fileEncryptionService: FileEncryptionService,
//     ) {}

//     /**
//      * Upload prescription document
//      */
//     @Post('upload/:prescriptionId')
//     @UseInterceptors(
//         FileInterceptor('file', {
//             storage: diskStorage({
//                 destination: './temp-uploads',
//                 filename: (req, file, cb) => {
//                     cb(null, `${uuidv4()}-${file.originalname}`);
//                 },
//             }),
//         }),
//     )
//     async uploadPrescription(
//         @Param('prescriptionId') prescriptionId: number,
//         @UploadedFile() file: Express.Multer.File,
//     ) {
//         const encryptedPath = `./encrypted-prescriptions/${prescriptionId}-${uuidv4()}.enc`;

//         await fs.mkdir('./encrypted-prescriptions', { recursive: true });

//         // Encrypt
//         const metadata = await this.fileEncryptionService.encryptFile(
//             file.path,
//             encryptedPath,
//             {
//                 originalName: file.originalname,
//                 mimeType: file.mimetype,
//             },
//         );

//         // Clean up temp file
//         await fs.unlink(file.path);

//         // Save to database
//         // await this.prescriptionRepository.update(prescriptionId, {
//         //     documentPath: encryptedPath,
//         //     documentMetadata: metadata,
//         // });

//         return {
//             success: true,
//             prescriptionId,
//             metadata,
//         };
//     }

//     /**
//      * Download prescription
//      */
//     @Get('download/:prescriptionId')
//     async downloadPrescription(
//         @Param('prescriptionId') prescriptionId: number,
//         @Res() res: Response,
//     ) {
//         // Fetch from database
//         // const prescription = await this.prescriptionRepository.findOne({
//         //     where: { id: prescriptionId },
//         // });

//         const tempPath = `./temp-downloads/${uuidv4()}.pdf`;
//         await fs.mkdir('./temp-downloads', { recursive: true });

//         // Decrypt
//         // await this.fileEncryptionService.decryptFile(
//         //     prescription.documentPath,
//         //     tempPath,
//         // );

//         // Send to client
//         res.download(tempPath, 'prescription.pdf', async (err) => {
//             await fs.unlink(tempPath).catch(() => {});
//         });
//     }
// }

// // ============================================
// // Example 4: Batch File Encryption
// // ============================================

// @Controller('admin/encryption')
// export class EncryptionAdminController {
//     constructor(
//         private fileEncryptionService: FileEncryptionService,
//     ) {}

//     /**
//      * Encrypt multiple files at once
//      */
//     @Post('batch-encrypt')
//     async batchEncrypt(@Body() body: { filePaths: string[] }) {
//         const results = [];

//         for (const filePath of body.filePaths) {
//             try {
//                 const outputPath = `${filePath}.enc`;
//                 const metadata = await this.fileEncryptionService.encryptFile(
//                     filePath,
//                     outputPath,
//                 );
                
//                 results.push({
//                     filePath,
//                     success: true,
//                     outputPath,
//                     metadata,
//                 });
//             } catch (error) {
//                 results.push({
//                     filePath,
//                     success: false,
//                     error: error.message,
//                 });
//             }
//         }

//         return { results };
//     }
// }
