import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { role_type } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { MemoryCacheService } from 'src/cache/memory-cache.service';

/** Same keys and TTL as AuthService (refresh token tracking / blacklist). */
const userTokensKey = (userId: string) => `refresh:token:user:${userId}`;
const blacklistKey = (token: string) => `refresh:token:blacklist:${token}`;
const BLACKLIST_TTL = 30 * 24 * 60 * 60;

/** All accounts on the platform: search, suspend, sign out, reset password. */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cache: MemoryCacheService,
  ) {}

  async list(params: {
    search?: string;
    role?: string;
    status?: string; // active | suspended | never_logged_in | inactive_30
    sort?: string;
    page?: number;
    pageSize?: number;
  }) {
    const pg = Math.max(1, Number(params.page) || 1);
    const size = Math.min(100, Math.max(1, Number(params.pageSize) || 25));
    const args: any[] = [];
    const where: string[] = ['1=1'];
    const add = (v: any) => {
      args.push(v);
      return `$${args.length}`;
    };
    if (params.role) where.push(`u.role::text = ${add(params.role)}`);
    if (params.search) {
      const p = add(`%${params.search}%`);
      where.push(
        `(u.email ILIKE ${p} OR u."phoneNumber" ILIKE ${p} OR (u."firstName" || ' ' || u."lastName") ILIKE ${p})`,
      );
    }
    switch (params.status) {
      case 'suspended':
        where.push('u.suspended_at IS NOT NULL');
        break;
      case 'active':
        where.push(
          `u.suspended_at IS NULL AND u."lastLogin" > now() - interval '30 days'`,
        );
        break;
      case 'inactive_30':
        where.push(
          `u.suspended_at IS NULL AND u."lastLogin" <= now() - interval '30 days'`,
        );
        break;
      case 'never_logged_in':
        where.push('u."lastLogin" IS NULL');
        break;
    }
    const order =
      {
        newest: 'u."createdAt" DESC',
        last_login: 'u."lastLogin" DESC NULLS LAST',
        name: 'u."lastName", u."firstName"',
      }[params.sort ?? 'newest'] ?? 'u."createdAt" DESC';

    const base = `FROM "user" u WHERE ${where.join(' AND ')}`;
    const [items, [{ total }], byRole] = await Promise.all([
      this.dataSource.query(
        `SELECT u.id, u."firstName", u."lastName", u.email, u."phoneNumber", u.role, u."isActive",
                u.suspended_at AS "suspendedAt", u."lastLogin", u."createdAt", u."preferredLanguage",
                (u.password IS NOT NULL) AS "hasPassword",
                (SELECT COUNT(*) FROM appointment a WHERE a.user_id = u.id)::int AS appointments
           ${base} ORDER BY ${order} LIMIT ${size} OFFSET ${(pg - 1) * size}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
      this.dataSource.query(
        `SELECT role, COUNT(*)::int AS n FROM "user" GROUP BY role ORDER BY n DESC`,
      ),
    ]);
    return {
      items,
      total,
      page: pg,
      pageSize: size,
      byRole: Object.fromEntries(byRole.map((r: any) => [r.role, Number(r.n)])),
    };
  }

  private async target(actor: { sub: string; role: string }, userId: string) {
    if (actor.sub === userId)
      throw new BadRequestException('You cannot do this on your own account');
    const user = await this.dataSource
      .getRepository(UserEntity)
      .findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    const isAdminTarget = [role_type.ADMIN, role_type.SUPER_ADMIN].includes(
      user.role,
    );
    if (isAdminTarget && actor.role !== role_type.SUPER_ADMIN) {
      throw new ForbiddenException(
        'Only a super admin can change an admin account',
      );
    }
    return user;
  }

  /** Invalidate every refresh token: the user is signed out on all devices within 15 min. */
  async revokeSessions(actor: { sub: string; role: string }, userId: string) {
    await this.target(actor, userId);
    return { revoked: await this.revokeAll(userId) };
  }

  private async revokeAll(userId: string): Promise<number> {
    const tokens: string[] =
      (await this.cache.smembers(userTokensKey(userId))) || [];
    await Promise.all(
      tokens.map((t) =>
        this.cache.set(blacklistKey(t), '1', 'EX', BLACKLIST_TTL),
      ),
    );
    await this.cache.del(userTokensKey(userId));
    return tokens.length;
  }

  async suspend(
    actor: { sub: string; role: string },
    userId: string,
    reason?: string,
  ) {
    await this.target(actor, userId);
    await this.dataSource.getRepository(UserEntity).update(userId, {
      suspendedAt: new Date(),
      suspensionReason: reason?.trim().slice(0, 1000) || null,
    });
    const revoked = await this.revokeAll(userId);
    return { id: userId, suspended: true, revoked };
  }

  async unsuspend(actor: { sub: string; role: string }, userId: string) {
    await this.target(actor, userId);
    await this.dataSource
      .getRepository(UserEntity)
      .update(userId, { suspendedAt: null, suspensionReason: null });
    return { id: userId, suspended: false };
  }

  /** Remove the password: the user signs in with a one-time code and can set a new one. */
  async resetPassword(actor: { sub: string; role: string }, userId: string) {
    await this.target(actor, userId);
    await this.dataSource.query(
      `UPDATE "user" SET password = NULL, password_set_at = NULL WHERE id = $1`,
      [userId],
    );
    const revoked = await this.revokeAll(userId);
    return { id: userId, passwordReset: true, revoked };
  }
}
