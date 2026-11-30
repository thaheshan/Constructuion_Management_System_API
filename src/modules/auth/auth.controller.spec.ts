import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: any;

  beforeEach(async () => {
    authService = {
      login: jest.fn().mockResolvedValue({
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
        tokenType: 'Bearer',
        expiresIn: 900,
        user: { id: 'u1', email: 'test@construction.lk' },
      }),
      refreshTokens: jest.fn().mockResolvedValue({
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        tokenType: 'Bearer',
        expiresIn: 900,
      }),
      logout: jest.fn().mockResolvedValue({
        message: 'Logged out successfully',
      }),
      register: jest.fn().mockResolvedValue({
        statusCode: 201,
        message: 'User registered successfully',
        user: {
          id: 'u-reg-1',
          fullName: 'Kamal Perera',
          email: 'kamal@example.com',
          phone: '+94771234567',
          role: 'STAFF',
          roleApprovalStatus: 'PENDING',
        },
        accessToken: 'reg-access-token',
        refreshToken: 'reg-refresh-token',
        tokenType: 'Bearer',
        expiresIn: 900,
      }),
      checkAvailability: jest.fn().mockResolvedValue({
        available: true,
        message: 'All checked identifiers are available',
        email: { checked: true, available: true, message: 'Email address is available' },
        phone: { checked: true, available: true, message: 'Mobile number is available' },
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should call authService.login and return authentication payload', async () => {
    const dto = { identifier: 'test@construction.lk', password: 'Password123!', rememberMe: true };
    const result = await controller.login(dto, '127.0.0.1', 'Mozilla/5.0');

    expect(authService.login).toHaveBeenCalledWith(dto, '127.0.0.1', 'Mozilla/5.0');
    expect(result.accessToken).toBe('mock-access-token');
    expect(result.refreshToken).toBe('mock-refresh-token');
  });

  it('should call authService.refreshTokens and return renewed tokens', async () => {
    const dto = { refreshToken: 'valid-token' };
    const result = await controller.refreshTokens(dto, '127.0.0.1', 'Mozilla/5.0');

    expect(authService.refreshTokens).toHaveBeenCalledWith(dto, '127.0.0.1', 'Mozilla/5.0');
    expect(result.accessToken).toBe('new-access-token');
  });

  it('should call authService.logout and return logout confirmation', async () => {
    const dto = { refreshToken: 'token-to-revoke' };
    const result = await controller.logout(dto);

    expect(authService.logout).toHaveBeenCalledWith(dto);
    expect(result.message).toBe('Logged out successfully');
  });

  it('should call authService.register and return 201 created user payload', async () => {
    const dto = {
      fullName: 'Kamal Perera',
      email: 'kamal@example.com',
      phone: '0771234567',
      password: 'Password123',
    };
    const result = await controller.register(dto as any, '127.0.0.1', 'Mozilla/5.0');

    expect(authService.register).toHaveBeenCalledWith(dto, '127.0.0.1', 'Mozilla/5.0');
    expect(result.statusCode).toBe(201);
    expect(result.user.email).toBe('kamal@example.com');
  });

  it('should call authService.checkAvailability and return availability status', async () => {
    const query = { email: 'check@example.com', phone: '0771234567' };
    const result = await controller.checkAvailability(query);

    expect(authService.checkAvailability).toHaveBeenCalledWith(query);
    expect(result.available).toBe(true);
    expect(result.email?.available).toBe(true);
  });
});
