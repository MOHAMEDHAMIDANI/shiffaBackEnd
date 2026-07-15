/**
 * Interfaces for the v2 chunked encryption format.
 *
 * Each encrypted file stored in Supabase consists of two objects:
 *   {storagePath}.enc          — concatenated encrypted chunks
 *   {storagePath}.manifest.enc — this manifest, itself AES-256-GCM encrypted
 *
 * The manifest IV and auth tag are stored in the DB row
 * (manifestIv / manifestTag columns on MedicalDocumentEntity).
 */

export interface ChunkMeta {
  /** Zero-based chunk index. */
  index: number;
  /** Byte offset of this chunk's ciphertext in the .enc object. */
  ciphertextOffset: number;
  /** Length of this chunk's ciphertext INCLUDING the 16-byte GCM tag appended at the end. */
  ciphertextLength: number;
  /** Base64-encoded 16-byte GCM auth tag — stored here for fast lookup. */
  authTag: string;
}

export interface ChunkManifest {
  /** Format version — always 2 for chunked files. */
  version: 2;
  /** Nominal chunk size in bytes (e.g. 1_048_576 = 1 MB). Last chunk may be smaller. */
  chunkSize: number;
  /** Total plaintext size in bytes. */
  originalSize: number;
  /** Total number of chunks. */
  chunkCount: number;
  /** Key version tag (e.g. "v1", "v2") — used to look up the decryption key. */
  keyVersionTag: string;
  /** Base64-encoded 12-byte base IV. Per-chunk IVs are derived via XOR with chunk index. */
  baseIv: string;
  /** Per-chunk metadata array, ordered by index. */
  chunks: ChunkMeta[];
}
