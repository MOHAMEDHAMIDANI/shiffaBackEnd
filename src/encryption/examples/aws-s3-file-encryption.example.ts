// // Example: Encrypt file then upload to AWS S3, download then decrypt

// import { Injectable } from '@nestjs/common';
// import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
// import { FileEncryptionService } from '../file-encryption.service';
// import { createWriteStream } from 'fs';
// import { pipeline } from 'stream/promises';

// @Injectable()
// export class EncryptedS3StorageService {
//     private readonly s3: S3Client;

//     constructor(private fileEncryptionService: FileEncryptionService) {
//         this.s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
//     }

//     /**
//      * Upload: encrypt locally, upload encrypted file + metadata JSON to S3
//      */
//     async uploadEncryptedFile(
//         localPath: string,
//         s3Bucket: string,
//         s3Key: string,
//         originalName: string,
//         mimeType?: string,
//     ) {
//         const encryptedPath = `${localPath}.enc`;

//         const metadata = await this.fileEncryptionService.encryptFile(
//             localPath,
//             encryptedPath,
//             { originalName, mimeType },
//         );

//         await this.s3.send(
//             new PutObjectCommand({
//                 Bucket: s3Bucket,
//                 Key: s3Key,
//                 Body: await import('fs').then((m) => m.createReadStream(encryptedPath)),
//                 ContentType: 'application/octet-stream',
//             }),
//         );

//         await this.s3.send(
//             new PutObjectCommand({
//                 Bucket: s3Bucket,
//                 Key: `${s3Key}.meta`,
//                 Body: JSON.stringify(metadata),
//                 ContentType: 'application/json',
//             }),
//         );

//         return { s3Key, metadata };
//     }

//     /**
//      * Download: fetch encrypted file + metadata from S3, decrypt locally
//      */
//     async downloadDecryptedFile(
//         s3Bucket: string,
//         s3Key: string,
//         outputPath: string,
//     ) {
//         const encryptedPath = `${outputPath}.enc`;

//         const encryptedObject = await this.s3.send(
//             new GetObjectCommand({
//                 Bucket: s3Bucket,
//                 Key: s3Key,
//             }),
//         );

//         if (!encryptedObject.Body) {
//             throw new Error('Encrypted file body is empty');
//         }

//         await pipeline(encryptedObject.Body as NodeJS.ReadableStream, createWriteStream(encryptedPath));

//         const metadataObject = await this.s3.send(
//             new GetObjectCommand({
//                 Bucket: s3Bucket,
//                 Key: `${s3Key}.meta`,
//             }),
//         );

//         if (!metadataObject.Body) {
//             throw new Error('Metadata body is empty');
//         }

//         const metadataJson = await streamToString(metadataObject.Body as NodeJS.ReadableStream);
//         const metadata = JSON.parse(metadataJson);

//         await this.fileEncryptionService.decryptFile(encryptedPath, outputPath, metadata);

//         return { outputPath, metadata };
//     }
// }

// async function streamToString(stream: NodeJS.ReadableStream): Promise<string> {
//     return new Promise((resolve, reject) => {
//         const chunks: Buffer[] = [];
//         stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
//         stream.on('error', reject);
//         stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
//     });
// }
