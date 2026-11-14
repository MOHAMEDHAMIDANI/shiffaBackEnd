import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum ArticleCategory {
  GENERAL = 'GENERAL',
  DIABETES = 'DIABETES',
  HYPERTENSION = 'HYPERTENSION',
  HEART = 'HEART',
  MENTAL_HEALTH = 'MENTAL_HEALTH',
  NUTRITION = 'NUTRITION',
  MEDICATIONS = 'MEDICATIONS',
  WOMENS_HEALTH = 'WOMENS_HEALTH',
  PEDIATRICS = 'PEDIATRICS',
  RESPIRATORY = 'RESPIRATORY',
}

export enum ArticleReadingLevel {
  EASY = 'EASY',       // Plain language, ~6th grade
  MEDIUM = 'MEDIUM',   // General adult reading
  ADVANCED = 'ADVANCED', // Medical detail for informed patients
}

@Entity('health_article')
export class HealthArticleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 300 })
  title: string;

  @Column({ type: 'varchar', length: 600, nullable: true })
  subtitle: string;

  /** Short excerpt shown in card view */
  @Column({ type: 'text' })
  summary: string;

  /** Full rich-text body (stored as HTML or markdown) */
  @Column({ type: 'text' })
  body: string;

  @Index()
  @Column({ type: 'enum', enum: ArticleCategory, default: ArticleCategory.GENERAL })
  category: ArticleCategory;

  @Column({ type: 'enum', enum: ArticleReadingLevel, default: ArticleReadingLevel.EASY })
  readingLevel: ArticleReadingLevel;

  /** Language code: 'fr', 'en', 'ar' */
  @Index()
  @Column({ type: 'varchar', length: 10, default: 'fr' })
  language: string;

  /** Group ID linking translations of the same article (e.g. "diabetes-guide-t2") */
  @Index()
  @Column({ type: 'varchar', length: 120, nullable: true })
  translationGroupId: string;

  /** URL-friendly slug, e.g. "how-to-manage-diabetes" */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 350 })
  slug: string;

  /** Cover image URL (from storage) */
  @Column({ type: 'text', nullable: true })
  coverImageUrl: string;

  /** Estimated reading time in minutes */
  @Column({ type: 'int', default: 3 })
  readingTimeMinutes: number;

  /** Tags for flexible filtering: ["blood sugar", "insulin", "diet"] */
  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  @Index()
  @Column({ type: 'boolean', default: false })
  isPublished: boolean;

  /** When set, article auto-hides after this date (content freshness) */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  /** Admin user id who created/last modified this article */
  @Column({ type: 'uuid', nullable: true })
  authorId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
