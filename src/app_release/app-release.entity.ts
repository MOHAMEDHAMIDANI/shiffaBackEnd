import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** One downloadable build of the Shiffa mobile app (Android APK, sideloaded from the site). */
@Entity('app_release')
@Index('idx_app_release_platform', ['platform', 'isActive', 'versionCode'])
export class AppReleaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16, default: 'android' })
  platform: string;

  @Column({ name: 'version_name', type: 'varchar', length: 32 })
  versionName: string;

  @Column({ name: 'version_code', type: 'int' })
  versionCode: number;

  /** Builds below this one must update (blocking sheet in the app). */
  @Column({ name: 'min_supported_version_code', type: 'int', default: 0 })
  minSupportedVersionCode: number;

  /** { fr?, en?, ar? } release notes shown on the download page and in the app. */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  notes: Record<string, string>;

  @Column({ name: 'file_key', type: 'varchar', length: 255 })
  fileKey: string;

  @Column({ name: 'size_bytes', type: 'bigint' })
  sizeBytes: string;

  @Column({ type: 'varchar', length: 64 })
  sha256: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'download_count', type: 'int', default: 0 })
  downloadCount: number;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
