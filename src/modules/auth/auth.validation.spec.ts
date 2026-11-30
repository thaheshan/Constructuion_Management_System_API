import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { RegisterDto } from './dto/register.dto';
import { CheckAvailabilityDto } from './dto/check-availability.dto';

describe('Auth Validation Suite (BE-06)', () => {
  describe('RegisterDto Validation', () => {
    const validBasePayload = {
      fullName: 'Kamal Silva Perera',
      email: 'kamal.silva@construction.lk',
      phone: '0771234567',
      password: 'SecurePassword123',
      nic: '199212345678',
    };

    it('should pass validation with valid registration details', async () => {
      const dto = plainToInstance(RegisterDto, validBasePayload);
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    describe('Password Policy Validation (min 8 characters with 1 number)', () => {
      it.each([
        ['Password123'],
        ['valid1pass'],
        ['12345678a'],
        ['P@ssword1'],
        ['longpasswordwithnumber9!'],
      ])('should accept valid password meeting policy: %s', async (password) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          password,
        });
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it.each([
        ['short1', 'Password must be at least 8 characters long'],
        ['1234567', 'Password must be at least 8 characters long'],
        ['', 'Password must be at least 8 characters long'],
        ['NoNumbersAtAll', 'contain at least 1 number'],
        ['passwordonly', 'contain at least 1 number'],
        ['PASSWORD_ONLY!', 'contain at least 1 number'],
      ])('should reject weak password "%s"', async (password, expectedMessageSnippet) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          password,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        const passwordError = errors.find((e) => e.property === 'password');
        expect(passwordError).toBeDefined();
        const messages = Object.values(passwordError?.constraints || {}).join(' ');
        expect(messages).toContain(expectedMessageSnippet);
      });
    });

    describe('Email Validation', () => {
      it.each([
        ['user@example.com'],
        ['kamal.silva@construction.lk'],
        ['engineer+site1@firm.co.uk'],
      ])('should accept valid email: %s', async (email) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          email,
        });
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it.each([
        ['not-an-email'],
        ['user@'],
        ['@domain.com'],
        ['user@domain'],
        [''],
      ])('should reject invalid email: "%s"', async (email) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          email,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        const emailError = errors.find((e) => e.property === 'email');
        expect(emailError).toBeDefined();
      });
    });

    describe('Phone and Mobile Format Validation', () => {
      it.each([
        ['0771234567'],
        ['0712345678'],
        ['+94771234567'],
        ['94771234567'],
        ['0112345678'],
      ])('should accept valid phone format: %s', async (phone) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          phone,
        });
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it('should accept mobile attribute instead of phone', async () => {
        const payload: any = { ...validBasePayload };
        delete payload.phone;
        payload.mobile = '0779876543';

        const dto = plainToInstance(RegisterDto, payload);
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it('should reject when both phone and mobile are missing', async () => {
        const payload: any = { ...validBasePayload };
        delete payload.phone;
        delete payload.mobile;

        const dto = plainToInstance(RegisterDto, payload);
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
      });

      it.each([
        ['12345'],
        ['077123'],
        ['lettersnotnum'],
        ['+12025550123'],
      ])('should reject invalid phone format: "%s"', async (phone) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          phone,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        const phoneError = errors.find((e) => e.property === 'phone');
        expect(phoneError).toBeDefined();
      });
    });

    describe('Sri Lankan NIC Validation', () => {
      it.each([
        ['198512345678'], // New 12-digit
        ['200012345678'],
        ['921234567V'],  // Old 9-digit + V
        ['921234567X'],  // Old 9-digit + X
        ['921234567v'],
        ['921234567x'],
      ])('should accept valid NIC format: %s', async (nic) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          nic,
        });
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it('should allow omitting NIC (optional field in DTO)', async () => {
        const payload: any = { ...validBasePayload };
        delete payload.nic;

        const dto = plainToInstance(RegisterDto, payload);
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it.each([
        ['12345'],
        ['1985123456789'], // 13 digits
        ['921234567A'],   // Old with invalid letter
        ['abcdefghij'],
      ])('should reject invalid NIC format: "%s"', async (nic) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          nic,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        const nicError = errors.find((e) => e.property === 'nic');
        expect(nicError).toBeDefined();
      });
    });

    describe('Full Name Validation', () => {
      it.each([
        ['Sunil Perera'],
        ['K. A. Sunil Shantha Perera'],
        ['Mary-Jane Watson'],
        ["O'Connor Smith"],
      ])('should accept valid NIC-style name: %s', async (fullName) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          fullName,
        });
        const errors = await validate(dto);
        expect(errors.length).toBe(0);
      });

      it.each([
        ['Jo', 'Full name must be at least 3 characters long'],
        ['Sunil123 Perera', 'letters, spaces, dots, hyphens, or apostrophes'],
        ['Perera <script>', 'letters, spaces, dots, hyphens, or apostrophes'],
      ])('should reject invalid full name: "%s"', async (fullName, expectedSnippet) => {
        const dto = plainToInstance(RegisterDto, {
          ...validBasePayload,
          fullName,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        const nameError = errors.find((e) => e.property === 'fullName');
        expect(nameError).toBeDefined();
        const messages = Object.values(nameError?.constraints || {}).join(' ');
        expect(messages).toContain(expectedSnippet);
      });
    });
  });

  describe('CheckAvailabilityDto Validation', () => {
    it('should accept valid query with email and phone', async () => {
      const dto = plainToInstance(CheckAvailabilityDto, {
        email: 'check@construction.lk',
        phone: '0771234567',
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should reject invalid email format in query', async () => {
      const dto = plainToInstance(CheckAvailabilityDto, {
        email: 'invalid-email',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      const emailError = errors.find((e) => e.property === 'email');
      expect(emailError).toBeDefined();
    });

    it('should reject invalid phone format in query', async () => {
      const dto = plainToInstance(CheckAvailabilityDto, {
        phone: '12345',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      const phoneError = errors.find((e) => e.property === 'phone');
      expect(phoneError).toBeDefined();
    });
  });
});
