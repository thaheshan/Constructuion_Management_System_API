import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RATE_LIMIT_KEY, RateLimitGuard } from './rate-limit.guard';

describe('RateLimitGuard', () => {
  let guard: RateLimitGuard;
  let reflector: jest.Mocked<Reflector>;

  const createMockContext = (ip = '127.0.0.1', handlerName = 'register'): ExecutionContext => {
    const headers: Record<string, string> = {};
    const handler = { name: handlerName };
    class MockController {}

    return {
      getHandler: () => handler as any,
      getClass: () => MockController as any,
      switchToHttp: () => ({
        getRequest: () => ({ ip }),
        getResponse: () => ({
          setHeader: (k: string, v: string) => {
            headers[k] = v;
          },
          _headers: headers,
        }),
      }),
    } as unknown as ExecutionContext;
  };

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>;
    guard = new RateLimitGuard(reflector);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should allow requests when no rate limit metadata is configured', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const ctx = createMockContext();
    expect(guard.canActivate(ctx)).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(RATE_LIMIT_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
  });

  it('should allow requests up to the limit and throw 429 Too Many Requests when exceeded', () => {
    reflector.getAllAndOverride.mockReturnValue({ limit: 2, windowMs: 60_000 });
    const ctx = createMockContext('10.0.0.5', 'checkAvailability');

    expect(guard.canActivate(ctx)).toBe(true);
    expect(guard.canActivate(ctx)).toBe(true);

    try {
      guard.canActivate(ctx);
      fail('Expected 429 HttpException');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });

  it('should reset the window once windowMs elapses', () => {
    let fakeNow = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    reflector.getAllAndOverride.mockReturnValue({ limit: 1, windowMs: 10_000 });
    const ctx = createMockContext('10.0.0.6', 'register');

    expect(guard.canActivate(ctx)).toBe(true);
    expect(() => guard.canActivate(ctx)).toThrow(HttpException);

    fakeNow += 10_001;
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('should isolate limits across different client IPs', () => {
    reflector.getAllAndOverride.mockReturnValue({ limit: 1, windowMs: 60_000 });
    const ctxA = createMockContext('10.0.0.10', 'register');
    const ctxB = createMockContext('10.0.0.11', 'register');

    expect(guard.canActivate(ctxA)).toBe(true);
    expect(guard.canActivate(ctxB)).toBe(true);
    expect(() => guard.canActivate(ctxA)).toThrow(HttpException);
  });
});
