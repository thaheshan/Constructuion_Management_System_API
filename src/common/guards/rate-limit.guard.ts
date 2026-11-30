import {
  Injectable,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const RATE_LIMIT_KEY = 'rate_limit_options';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

/**
 * Attaches per-IP route throttling metadata (requests allowed per time window in ms).
 */
export const RateLimit = (limit: number, windowMs: number) =>
  SetMetadata(RATE_LIMIT_KEY, { limit, windowMs } as RateLimitOptions);

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight fixed-window per-IP rate limiter for sensitive public endpoints.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateBucket>();
  private readonly MAX_BUCKETS = 10_000;

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!options || options.limit <= 0 || options.windowMs <= 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const clientIp = request?.ip || request?.socket?.remoteAddress || 'unknown';
    const routeKey = `${context.getClass().name}:${context.getHandler().name}:${clientIp}`;
    const now = Date.now();

    if (this.buckets.size >= this.MAX_BUCKETS) {
      this.pruneExpired(now);
    }

    const existing = this.buckets.get(routeKey);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(routeKey, { count: 1, resetAt: now + options.windowMs });
      return true;
    }

    if (existing.count >= options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      const response = context.switchToHttp().getResponse();
      if (response && typeof response.setHeader === 'function') {
        response.setHeader('Retry-After', String(retryAfterSeconds));
      }
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: `Rate limit exceeded. Please try again in ${retryAfterSeconds} second(s).`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    existing.count += 1;
    return true;
  }

  private pruneExpired(now: number): void {
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
    // Evict oldest bucket if map remains saturated under burst load
    if (this.buckets.size >= this.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }
}
