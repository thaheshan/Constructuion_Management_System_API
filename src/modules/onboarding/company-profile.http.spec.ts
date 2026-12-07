import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { OnboardingStatus, Role } from '@prisma/client';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { FieldValidationPipe } from '../../common/pipes/field-validation.pipe';

describe('Company Profile HTTP Integration Tests (BE-10)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let jwtService: JwtService;

  let storedUsers: Array<any>;
  let storedOwnerDetails: Array<any>;
  let storedCompanies: Array<any>;
  let storedDrafts: Array<any>;
  let storedAuditLogs: Array<any>;

  const TEST_JWT_SECRET = 'test-cms-onboarding-jwt-secret-key-at-least-32-chars';

  const makeToken = (user: { id: string; email: string; role: Role }) =>
    jwtService.sign({ sub: user.id, email: user.email, role: user.role });

  beforeAll(async () => {
    storedUsers = [];
    storedOwnerDetails = [];
    storedCompanies = [];
    storedDrafts = [];
    storedAuditLogs = [];

    const mockPrisma: any = {
      $transaction: jest.fn((callback) => callback(mockPrisma)),
      user: {
        findUnique: jest.fn(({ where, include }: any) => {
          const user = storedUsers.find((u) => u.id === where.id) || null;
          if (!user) return null;
          const result: any = { ...user };
          if (include?.ownerDetail) {
            result.ownerDetail =
              storedOwnerDetails.find((od) => od.userId === user.id) || null;
          }
          if (include?.company) {
            result.company =
              storedCompanies.find((c) => c.ownerId === user.id) || null;
          }
          return result;
        }),
      },
      ownerDetail: {
        updateMany: jest.fn(({ where, data }: any) => {
          let count = 0;
          storedOwnerDetails.forEach((od, idx) => {
            if (od.userId === where.userId) {
              storedOwnerDetails[idx] = { ...od, ...data, updatedAt: new Date() };
              count++;
            }
          });
          return { count };
        }),
      },
      company: {
        findUnique: jest.fn(({ where }: any) => {
          if (where.ownerId) {
            return storedCompanies.find((c) => c.ownerId === where.ownerId) || null;
          }
          if (where.id) {
            return storedCompanies.find((c) => c.id === where.id) || null;
          }
          return null;
        }),
        findFirst: jest.fn(({ where }: any) => {
          const excludedOwnerId = where?.ownerId?.not;
          const conditions = where?.OR || [];
          return (
            storedCompanies.find((c) => {
              if (excludedOwnerId && c.ownerId === excludedOwnerId) return false;
              return conditions.some((cond: any) =>
                Object.entries(cond).every(([k, v]) => c[k] === v),
              );
            }) || null
          );
        }),
        create: jest.fn(({ data }: any) => {
          const company = {
            id: `company-${storedCompanies.length + 1}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          storedCompanies.push(company);
          return company;
        }),
        update: jest.fn(({ where, data }: any) => {
          const idx = storedCompanies.findIndex(
            (c) =>
              (where.ownerId && c.ownerId === where.ownerId) ||
              (where.id && c.id === where.id),
          );
          if (idx === -1) throw new Error('Company not found');
          storedCompanies[idx] = {
            ...storedCompanies[idx],
            ...data,
            updatedAt: new Date(),
          };
          return storedCompanies[idx];
        }),
      },
      onboardingDraft: {
        findFirst: jest.fn(({ where }: any) => {
          const matches = storedDrafts
            .filter((d) => !where.userId || d.userId === where.userId)
            .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
          return matches[0] || null;
        }),
        create: jest.fn(({ data }: any) => {
          const draft = {
            id: `draft-${storedDrafts.length + 1}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          storedDrafts.push(draft);
          return draft;
        }),
        update: jest.fn(({ where, data }: any) => {
          const idx = storedDrafts.findIndex((d) => d.id === where.id);
          if (idx === -1) throw new Error('Draft not found');
          storedDrafts[idx] = {
            ...storedDrafts[idx],
            ...data,
            updatedAt: new Date(),
          };
          return storedDrafts[idx];
        }),
      },
      auditLog: {
        create: jest.fn(({ data }: any) => {
          const log = {
            id: `audit-${storedAuditLogs.length + 1}`,
            createdAt: new Date(),
            ...data,
          };
          storedAuditLogs.push(log);
          return log;
        }),
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: TEST_JWT_SECRET,
          signOptions: { expiresIn: '15m' },
        }),
      ],
      controllers: [OnboardingController],
      providers: [
        OnboardingService,
        RolesGuard,
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === 'JWT_SECRET' ? TEST_JWT_SECRET : undefined,
          },
        },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    jwtService = moduleRef.get<JwtService>(JwtService);
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use((req: any, _res: any, next: () => void) => {
      if (
        !req.url.startsWith('/api/v1') &&
        (req.url === '/onboarding' ||
          req.url.startsWith('/onboarding/') ||
          req.url.startsWith('/onboarding?'))
      ) {
        req.url = '/api/v1' + req.url;
      }
      next();
    });
    app.useGlobalPipes(new FieldValidationPipe());

    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  const owner1 = {
    id: 'owner-1',
    fullName: 'Sunil Perera',
    email: 'sunil@lankacivil.lk',
    phone: '+94771234567',
    nic: '198512345678',
    role: Role.OWNER,
    isMasterOwner: true,
  };

  const owner2 = {
    id: 'owner-2',
    fullName: 'Kamal Silva',
    email: 'kamal@silvabuilders.lk',
    phone: '+94772223334',
    nic: '198812345678',
    role: Role.OWNER,
    isMasterOwner: false,
  };

  const supervisor = {
    id: 'sup-1',
    fullName: 'Nimal Fernando',
    email: 'nimal@lankacivil.lk',
    phone: '+94773334445',
    nic: '199012345678',
    role: Role.SITE_SUPERVISOR,
    isMasterOwner: false,
  };

  beforeEach(() => {
    storedUsers.length = 0;
    storedOwnerDetails.length = 0;
    storedCompanies.length = 0;
    storedDrafts.length = 0;
    storedAuditLogs.length = 0;

    storedUsers.push(owner1, owner2, supervisor);
    storedOwnerDetails.push({
      id: 'od-1',
      userId: owner1.id,
      companyName: 'Temp Name',
      designation: 'Owner',
    });
    storedDrafts.push({
      id: 'draft-owner-1',
      userId: owner1.id,
      email: owner1.email,
      step: 1,
      status: OnboardingStatus.IN_PROGRESS,
      data: {
        step: 1,
        fullName: owner1.fullName,
        email: owner1.email,
        phone: owner1.phone,
        nic: owner1.nic,
        isMasterOwner: true,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('should reject unauthenticated requests to POST/PUT /onboarding/company with 401 Unauthorized', async () => {
    const postRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(postRes.status).toBe(401);

    const putRes = await fetch(`${baseUrl}/api/v1/onboarding/company`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(putRes.status).toBe(401);
  });

  it('should reject non-Owner role with 403 Forbidden', async () => {
    const token = makeToken(supervisor);
    const res = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Test Builders',
        address: '12 Galle Road, Colombo',
        registrationNumber: 'PV 00123456',
      }),
    });
    expect(res.status).toBe(403);
  });

  it('should return 400 with field-level errors and fieldErrors for bad TIN, ETF, EPF, currency, and financialYear', async () => {
    const token = makeToken(owner1);
    const res = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Lanka Civil Works (Pvt) Ltd',
        address: 'No. 45, High Level Road, Nugegoda',
        registrationNumber: 'PV 00123456',
        tinNumber: 'BAD-TIN',
        etfNumber: '999',
        epfNumber: '12345',
        currency: 'RUPEES',
        financialYear: '2026/2025',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(Array.isArray(body.errors)).toBe(true);
    expect(body.fieldErrors).toBeDefined();
    expect(body.fieldErrors.tinNumber).toBeDefined();
    expect(body.fieldErrors.etfNumber).toBeDefined();
    expect(body.fieldErrors.epfNumber).toBeDefined();
    expect(body.fieldErrors.currency).toBeDefined();
    expect(body.fieldErrors.financialYear).toBeDefined();
    expect(body.errors.map((e: any) => e.field)).toEqual(
      expect.arrayContaining([
        'tinNumber',
        'etfNumber',
        'epfNumber',
        'currency',
        'financialYear',
      ]),
    );
    expect(storedCompanies).toHaveLength(0);
  });

  it('should save valid company profile via POST /onboarding/company, update draft step 2, and return it on GET /onboarding/draft', async () => {
    const token = makeToken(owner1);
    const postRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Lanka Civil Works (Pvt) Ltd',
        businessType: 'Private Limited',
        businessEmail: 'contact@lankacivil.lk',
        businessPhone: '0112345678',
        website: 'https://lankacivil.lk',
        address: 'No. 45, High Level Road, Nugegoda',
        city: 'Nugegoda',
        district: 'Colombo',
        postalCode: '10250',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345-0000',
        vatNumber: '197512345-7000',
        epfNumber: 'a/001234',
        etfNumber: 'a/001234',
        currency: 'lkr',
        financialYear: 'APRIL_TO_MARCH',
      }),
    });

    const postBody = await postRes.json();
    expect(postRes.status).toBe(201);
    expect(postBody.success).toBe(true);
    expect(postBody.step).toBe(2);
    expect(postBody.company.companyName).toBe('Lanka Civil Works (Pvt) Ltd');
    expect(postBody.company.businessPhone).toBe('+94112345678');
    expect(postBody.company.epfNumber).toBe('A/001234');
    expect(postBody.company.etfNumber).toBe('A/001234');
    expect(postBody.company.currency).toBe('LKR');
    expect(postBody.company.financialYearStartMonth).toBe(4);
    expect(postBody.company.financialYearEndMonth).toBe(3);

    // Step 1 fields preserved inside draft + Step 2 company saved in draft
    expect(postBody.draft.step).toBe(2);
    expect(postBody.draft.data.fullName).toBe('Sunil Perera');
    expect(postBody.draft.data.company.registrationNumber).toBe('PV 00123456');

    // Resume via GET /onboarding/draft
    const draftRes = await fetch(`${baseUrl}/api/v1/onboarding/draft`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const draftBody = await draftRes.json();
    expect(draftRes.status).toBe(200);
    expect(draftBody.step).toBe(2);
    expect(draftBody.company.tinNumber).toBe('197512345-0000');
    expect(draftBody.draft.data.company.companyName).toBe(
      'Lanka Civil Works (Pvt) Ltd',
    );
  });

  it('should save valid data when optional statutory and business fields are empty', async () => {
    const token = makeToken(owner1);
    const res = await fetch(`${baseUrl}/api/v1/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Ruhunu Civil Contractors',
        address: '10 Matara Road, Galle',
        registrationNumber: 'W/54321',
        businessType: '',
        businessEmail: '',
        businessPhone: '',
        website: '',
        city: '',
        district: '',
        postalCode: '',
        tinNumber: '',
        vatNumber: '',
        epfNumber: '',
        etfNumber: '',
        currency: '',
        financialYear: '',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.company.registrationNumber).toBe('W/54321');
    expect(body.company.tinNumber).toBeNull();
    expect(body.company.vatNumber).toBeNull();
    expect(body.company.epfNumber).toBeNull();
    expect(body.company.etfNumber).toBeNull();
    expect(body.company.businessEmail).toBeNull();
    expect(body.company.currency).toBe('LKR');
    expect(body.company.financialYear).toBe('APRIL_TO_MARCH');
  });

  it('should update saved company profile via PUT /onboarding/company (update after save) and return 404 before create', async () => {
    const token = makeToken(owner1);

    // 1. PUT before create -> 404 Not Found
    const missingRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'First Save Needed Builders',
        address: '10 Galle Road, Colombo',
        registrationNumber: 'PV 00123456',
      }),
    });
    expect(missingRes.status).toBe(404);

    // 2. Initial POST save
    const createRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Lanka Civil Works (Pvt) Ltd',
        address: 'No. 45, High Level Road, Nugegoda',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345',
        epfNumber: 'A/001234',
        etfNumber: 'A/001234',
        currency: 'LKR',
        financialYear: 'APRIL_TO_MARCH',
      }),
    });
    expect(createRes.status).toBe(201);

    // 3. PUT update with modified statutory/currency/financialYear and cleared VAT/ETF
    const updateRes = await fetch(`${baseUrl}/api/v1/onboarding/company`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        companyName: 'Lanka Civil Holdings (Pvt) Ltd',
        address: 'No. 100, Duplication Road, Colombo 03',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345-0000',
        vatNumber: 'VAT-197512345-7000',
        epfNumber: 'B/009999',
        etfNumber: '',
        currency: 'USD',
        financialYear: 'JANUARY_TO_DECEMBER',
      }),
    });

    const updateBody = await updateRes.json();
    expect(updateRes.status).toBe(200);
    expect(updateBody.company.companyName).toBe('Lanka Civil Holdings (Pvt) Ltd');
    expect(updateBody.company.tinNumber).toBe('197512345-0000');
    expect(updateBody.company.vatNumber).toBe('VAT-197512345-7000');
    expect(updateBody.company.epfNumber).toBe('B/009999');
    expect(updateBody.company.etfNumber).toBeNull();
    expect(updateBody.company.currency).toBe('USD');
    expect(updateBody.company.financialYear).toBe('JANUARY_TO_DECEMBER');
    expect(updateBody.company.financialYearStartMonth).toBe(1);
    expect(updateBody.company.financialYearEndMonth).toBe(12);
    expect(storedCompanies).toHaveLength(1);
    expect(updateBody.draft.data.company.companyName).toBe(
      'Lanka Civil Holdings (Pvt) Ltd',
    );
  });

  it('should return 409 Conflict with field-level errors when another owner uses duplicate statutory identifiers', async () => {
    const token1 = makeToken(owner1);
    const token2 = makeToken(owner2);

    const firstRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token1}`,
      },
      body: JSON.stringify({
        companyName: 'Owner One Builders',
        address: '10 Galle Road, Colombo 03',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345',
      }),
    });
    expect(firstRes.status).toBe(201);

    const dupRes = await fetch(`${baseUrl}/onboarding/company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token2}`,
      },
      body: JSON.stringify({
        companyName: 'Owner Two Builders',
        address: '20 Kandy Road, Colombo 07',
        registrationNumber: 'PV 00123456',
        tinNumber: '197512345',
      }),
    });

    const dupBody = await dupRes.json();
    expect(dupRes.status).toBe(409);
    expect(dupBody.statusCode).toBe(409);
    expect(dupBody.fieldErrors.registrationNumber).toBeDefined();
    expect(dupBody.fieldErrors.tinNumber).toBeDefined();
  });
});
