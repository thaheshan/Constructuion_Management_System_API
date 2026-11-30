import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtModule } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';

describe('Auth HTTP Integration Tests (BE-06 Registration & Availability)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let storedUsers: Array<any>;

  beforeAll(async () => {
    storedUsers = [];

    const mockPrisma: any = {
      $transaction: jest.fn((callback) => callback(mockPrisma)),
      user: {
        findUnique: jest.fn(({ where }: any) => {
          if (where.email) {
            return storedUsers.find((u) => u.email === where.email) || null;
          }
          if (where.nic) {
            return storedUsers.find((u) => u.nic === where.nic) || null;
          }
          return null;
        }),
        findFirst: jest.fn(({ where }: any) => {
          const conditions = where.OR || [where];
          return (
            storedUsers.find((u) =>
              conditions.some((cond: any) => {
                if (cond.email && u.email === cond.email) return true;
                if (cond.nic && u.nic === cond.nic) return true;
                if (cond.phone) {
                  if (typeof cond.phone === 'string' && u.phone === cond.phone) return true;
                  if (Array.isArray(cond.phone?.in) && cond.phone.in.includes(u.phone)) return true;
                }
                return false;
              }),
            ) || null
          );
        }),
        create: jest.fn(({ data }: any) => {
          const newUser = {
            id: `usr-${storedUsers.length + 1}`,
            createdAt: new Date(),
            ...data,
          };
          storedUsers.push(newUser);
          return newUser;
        }),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({}),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'test-jwt-secret-key-at-least-32-chars-long',
          signOptions: { expiresIn: '15m' },
        }),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        RateLimitGuard,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use((req: any, _res: any, next: () => void) => {
      const isAuth = req.url === '/auth' || req.url.startsWith('/auth/') || req.url.startsWith('/auth?');
      if (isAuth && !req.url.startsWith('/api/v1')) {
        req.url = '/api/v1' + req.url;
      }
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    storedUsers.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /auth/register -> 201 Created for valid signup and hashes password', async () => {
    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Kamal Silva',
        email: 'KAMAL.Silva@Construction.lk',
        phone: '0771234567',
        password: 'Password123',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.statusCode).toBe(201);
    expect(body.user.email).toBe('kamal.silva@construction.lk');
    expect(body.user.phone).toBe('+94771234567');
    expect(body.user.role).toBe('STAFF');
    expect(body.user.roleApprovalStatus).toBe('PENDING');
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.accessToken).toBeDefined();
    expect(body.refreshToken).toBeDefined();

    // Confirm password was hashed in persisted store
    expect(storedUsers).toHaveLength(1);
    expect(await bcrypt.compare('Password123', storedUsers[0].passwordHash)).toBe(true);
  });

  it('POST /api/v1/auth/register -> 400 Bad Request for weak password', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Nimal Perera',
        email: 'nimal@construction.lk',
        phone: '0772223334',
        password: 'weakpassword',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(400);
    expect(JSON.stringify(body.message)).toContain('at least 1 number');
  });

  it('POST /auth/register -> strips extra role field via ValidationPipe and enforces default STAFF role', async () => {
    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Saman Fernando',
        email: 'saman@construction.lk',
        phone: '0773334445',
        password: 'Password123',
        role: 'OWNER',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.user.role).toBe('STAFF');
  });

  it('POST /auth/register -> 409 Conflict for duplicate email and duplicate mobile', async () => {
    // First signup
    const firstRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Kamal Silva',
        email: 'kamal@construction.lk',
        phone: '0771234567',
        password: 'Password123',
      }),
    });
    expect(firstRes.status).toBe(201);

    // Duplicate email
    const dupEmailRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Other User',
        email: 'kamal@construction.lk',
        phone: '0719998887',
        password: 'Password123',
      }),
    });
    const dupEmailBody = await dupEmailRes.json();
    expect(dupEmailRes.status).toBe(409);
    expect(dupEmailBody.message).toContain('Email is already registered');

    // Duplicate mobile (canonical format vs local 07 format)
    const dupPhoneRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Other User',
        email: 'other@construction.lk',
        phone: '+94771234567',
        password: 'Password123',
      }),
    });
    const dupPhoneBody = await dupPhoneRes.json();
    expect(dupPhoneRes.status).toBe(409);
    expect(dupPhoneBody.message).toContain('Mobile number is already registered');
  });

  it('GET /auth/availability & GET /api/v1/auth/availability -> 200 OK & 400 Bad Request', async () => {
    // Empty query -> 400
    const emptyRes = await fetch(`${baseUrl}/auth/availability`);
    expect(emptyRes.status).toBe(400);

    // Register one user first
    await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Kamal Silva',
        email: 'taken@construction.lk',
        phone: '0775556667',
        password: 'Password123',
      }),
    });

    // Check available pair -> 200 true
    const freeRes = await fetch(
      `${baseUrl}/api/v1/auth/availability?email=free@construction.lk&mobile=0711112223`,
    );
    const freeBody = await freeRes.json();
    expect(freeRes.status).toBe(200);
    expect(freeBody.available).toBe(true);
    expect(freeBody.email.available).toBe(true);
    expect(freeBody.phone.available).toBe(true);

    // Check taken mobile in +94 format -> 200 false
    const takenRes = await fetch(
      `${baseUrl}/auth/availability?email=taken@construction.lk&phone=%2B94775556667`,
    );
    const takenBody = await takenRes.json();
    expect(takenRes.status).toBe(200);
    expect(takenBody.available).toBe(false);
    expect(takenBody.email.available).toBe(false);
    expect(takenBody.phone.available).toBe(false);
  });
});
