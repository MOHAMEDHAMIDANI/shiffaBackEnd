import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, IsNull, LessThanOrEqual, Or } from 'typeorm';
import { HealthArticleEntity } from './entity/health-article.entity';
import { CreateHealthArticleDto } from './dto/create-health-article.dto';
import { UpdateHealthArticleDto } from './dto/update-health-article.dto';
import { QueryHealthArticleDto } from './dto/query-health-article.dto';
import { OnEvent } from '@nestjs/event-emitter';

@Injectable()
export class HealthArticleService {
  private readonly logger = new Logger(HealthArticleService.name);

  constructor(
    @InjectRepository(HealthArticleEntity)
    private readonly articleRepo: Repository<HealthArticleEntity>,
  ) {}

  // ─── Admin CRUD ──────────────────────────────────────────────────────────────

  async create(dto: CreateHealthArticleDto, adminId: string): Promise<HealthArticleEntity> {
    const exists = await this.articleRepo.findOne({ where: { slug: dto.slug } });
    if (exists) {
      throw new ConflictException(`An article with slug "${dto.slug}" already exists.`);
    }

    const article = this.articleRepo.create({
      ...dto,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      authorId: adminId,
    });

    return this.articleRepo.save(article);
  }

  async update(id: string, dto: UpdateHealthArticleDto): Promise<HealthArticleEntity> {
    const article = await this.findOneOrFail(id);

    // If slug changed, check uniqueness
    if (dto.slug && dto.slug !== article.slug) {
      const conflict = await this.articleRepo.findOne({ where: { slug: dto.slug } });
      if (conflict) {
        throw new ConflictException(`An article with slug "${dto.slug}" already exists.`);
      }
    }

    Object.assign(article, {
      ...dto,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : article.expiresAt,
    });

    return this.articleRepo.save(article);
  }

  async remove(id: string): Promise<void> {
    const article = await this.findOneOrFail(id);
    await this.articleRepo.remove(article);
  }

  async togglePublish(id: string): Promise<HealthArticleEntity> {
    const article = await this.findOneOrFail(id);
    article.isPublished = !article.isPublished;
    return this.articleRepo.save(article);
  }

  // ─── Public Queries ───────────────────────────────────────────────────────────

  /** Public listing — only published, non-expired articles */
  async findPublished(query: QueryHealthArticleDto) {
    const { search, category, tag, page = 1, limit = 12 } = query;

    const now = new Date();

    const qb = this.articleRepo
      .createQueryBuilder('a')
      .where('a.isPublished = true')
      .andWhere('(a.expiresAt IS NULL OR a.expiresAt > :now)', { now })
      .orderBy('a.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (search) {
      qb.andWhere(
        '(a.title ILIKE :q OR a.summary ILIKE :q OR a.tags::text ILIKE :q)',
        { q: `%${search}%` },
      );
    }

    if (category) {
      qb.andWhere('a.category = :category', { category });
    }

    if (query.language) {
      qb.andWhere('a.language = :language', { language: query.language });
    }

    if (tag) {
      qb.andWhere('a.tags::text ILIKE :tag', { tag: `%${tag}%` });
    }

    const [items, total] = await qb.getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /** Public single article by slug (enriched with available language translations) */
  async findBySlug(slug: string): Promise<any> {
    const now = new Date();
    const article = await this.articleRepo.findOne({
      where: { slug, isPublished: true },
    });

    if (!article || (article.expiresAt && article.expiresAt < now)) {
      throw new NotFoundException(`Article not found.`);
    }

    let availableTranslations: Array<{ language: string; slug: string; title: string }> = [];
    if (article.translationGroupId) {
      const peers = await this.articleRepo.find({
        where: { translationGroupId: article.translationGroupId, isPublished: true },
        select: ['id', 'language', 'slug', 'title'],
      });
      availableTranslations = peers.filter((p) => p.slug !== article.slug);
    }

    return {
      ...article,
      availableTranslations,
    };
  }

  /** Admin listing — all articles, including unpublished */
  async findAll(query: QueryHealthArticleDto) {
    const { search, category, isPublished, page = 1, limit = 20 } = query;

    const qb = this.articleRepo
      .createQueryBuilder('a')
      .orderBy('a.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (search) {
      qb.andWhere('(a.title ILIKE :q OR a.summary ILIKE :q)', { q: `%${search}%` });
    }

    if (category) {
      qb.andWhere('a.category = :category', { category });
    }

    if (isPublished !== undefined) {
      qb.andWhere('a.isPublished = :isPublished', { isPublished });
    }

    const [items, total] = await qb.getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string): Promise<HealthArticleEntity> {
    return this.findOneOrFail(id);
  }

  // ─── Content Freshness Cron ───────────────────────────────────────────────────

  /**
   * Auto-unpublishes articles whose expiresAt has passed.
   * Triggered daily by CentralCronWorker via EventEmitter2.
   */
  @OnEvent('cron.health-article.freshness')
  async handleContentFreshnessCheck() {
    const now = new Date();

    const stale = await this.articleRepo
      .createQueryBuilder('a')
      .where('a.isPublished = true')
      .andWhere('a.expiresAt IS NOT NULL')
      .andWhere('a.expiresAt <= :now', { now })
      .getMany();

    if (stale.length === 0) return;

    for (const article of stale) {
      article.isPublished = false;
    }

    await this.articleRepo.save(stale);

    this.logger.log(
      `Content freshness: auto-unpublished ${stale.length} expired article(s).`,
    );
  }

  // ─── Helper ───────────────────────────────────────────────────────────────────

  private async findOneOrFail(id: string): Promise<HealthArticleEntity> {
    const article = await this.articleRepo.findOne({ where: { id } });
    if (!article) throw new NotFoundException(`Article with id "${id}" not found.`);
    return article;
  }
}
