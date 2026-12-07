import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { SaveCompanyProfileDto } from './dto/save-company-profile.dto';

describe('SaveCompanyProfileDto Validation (BE-10)', () => {
  const validFullPayload = {
    companyName: 'Lanka Civil Works & Builders (Pvt) Ltd',
    businessType: 'Private Limited',
    businessEmail: 'info@lankacivil.lk',
    businessPhone: '0112345678',
    website: 'https://lankacivil.lk',
    address: 'No. 45, Galle Road, Colombo 03',
    city: 'Colombo',
    district: 'Colombo',
    postalCode: '00300',
    registrationNumber: 'PV 00123456',
    tinNumber: '197512345-0000',
    vatNumber: '197512345-7000',
    epfNumber: 'A/001234',
    etfNumber: 'A/001234',
    currency: 'LKR',
    financialYear: 'APRIL_TO_MARCH',
    financialYearStartMonth: 4,
  };

  it('should pass validation with complete valid company and statutory details', async () => {
    const dto = plainToInstance(SaveCompanyProfileDto, validFullPayload);
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('should pass validation when all optional fields are omitted', async () => {
    const dto = plainToInstance(SaveCompanyProfileDto, {
      companyName: 'Perera Constructions',
      address: '12 Kandy Road, Kadawatha',
      registrationNumber: 'PV 11358',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('should pass validation when all optional fields are empty strings (optional fields empty)', async () => {
    const dto = plainToInstance(SaveCompanyProfileDto, {
      companyName: 'Perera Constructions',
      address: '12 Kandy Road, Kadawatha',
      registrationNumber: 'PV 11358',
      businessType: '',
      businessEmail: '   ',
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
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.tinNumber).toBeUndefined();
    expect(dto.vatNumber).toBeUndefined();
    expect(dto.epfNumber).toBeUndefined();
    expect(dto.etfNumber).toBeUndefined();
  });

  it('should accept regNo alias when registrationNumber is omitted', async () => {
    const dto = plainToInstance(SaveCompanyProfileDto, {
      companyName: 'Perera Constructions',
      address: '12 Kandy Road, Kadawatha',
      regNo: 'PB 859',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  describe('Sri Lankan TIN Validation', () => {
    it.each([
      ['197512345'],
      ['114455667'],
      ['197512345-0000'],
      ['114455667-7000'],
    ])('should accept valid Sri Lankan TIN: "%s"', async (tinNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        tinNumber,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([
      ['12345'],
      ['12345678'],
      ['1234567890'],
      ['TIN-12345'],
      ['ABC123456'],
      ['197512345-00'],
      ['197512345-ABCD'],
    ])('should reject bad TIN format: "%s"', async (tinNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        tinNumber,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.find((e) => e.property === 'tinNumber')).toBeDefined();
    });
  });

  describe('Sri Lankan VAT Validation', () => {
    it.each([
      ['197512345'],
      ['197512345-7000'],
      ['VAT-11445566-7000'],
      ['VAT-114455667-7000'],
      ['vat-11445566-7000'],
    ])('should accept valid Sri Lankan VAT: "%s"', async (vatNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        vatNumber,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([
      ['12345'],
      ['VAT-INVALID'],
      ['12345678'],
      ['VAT-1234'],
    ])('should reject invalid VAT format: "%s"', async (vatNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        vatNumber,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.find((e) => e.property === 'vatNumber')).toBeDefined();
    });
  });

  describe('Sri Lankan EPF Employer Number Validation', () => {
    it.each([
      ['A/001234'],
      ['B/099999'],
      ['C-12345'],
      ['D 123456'],
      ['A123456'],
      ['WP/1234567'],
      ['a/001234'],
    ])('should accept valid Sri Lankan EPF number: "%s"', async (epfNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        epfNumber,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([
      ['123456'],
      ['123'],
      ['A/12'],
      ['A/123456789'],
      ['EPF-INVALID'],
      ['XYZ/12345'],
    ])('should reject bad EPF format: "%s"', async (epfNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        epfNumber,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.find((e) => e.property === 'epfNumber')).toBeDefined();
    });
  });

  describe('Sri Lankan ETF Employer Number Validation', () => {
    it.each([
      ['A/001234'],
      ['B/099999'],
      ['C-12345'],
      ['ETF-123456'],
      ['ETF/001234'],
      ['etf-123456'],
    ])('should accept valid Sri Lankan ETF number: "%s"', async (etfNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        etfNumber,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([
      ['123456'],
      ['123'],
      ['BAD-1234'],
      ['ETF-12'],
      ['ABC123'],
    ])('should reject bad ETF format: "%s"', async (etfNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        etfNumber,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.find((e) => e.property === 'etfNumber')).toBeDefined();
    });
  });

  describe('Business Registration Number Validation', () => {
    it.each([
      ['PV 00123456'],
      ['PV11358'],
      ['PB 859'],
      ['PQ 57'],
      ['W/123456'],
      ['BR-2026-001'],
    ])('should accept valid registrationNumber: "%s"', async (registrationNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        registrationNumber,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([
      [''],
      ['1'],
      ['INVALID'],
      ['PV-'],
      ['@@123'],
    ])('should reject invalid registrationNumber: "%s"', async (registrationNumber) => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        registrationNumber,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.find((e) => e.property === 'registrationNumber')).toBeDefined();
    });
  });

  describe('Currency, Financial Year & Contact Validation', () => {
    it.each([['LKR'], ['USD'], ['EUR'], ['GBP'], ['SGD'], ['AUD']])(
      'should accept supported ISO 4217 currency: %s',
      async (currency) => {
        const dto = plainToInstance(SaveCompanyProfileDto, {
          ...validFullPayload,
          currency,
        });
        const errors = await validate(dto);
        expect(errors).toHaveLength(0);
      },
    );

    it.each([['RUPEES'], ['XYZ'], ['123']])(
      'should reject invalid currency: "%s"',
      async (currency) => {
        const dto = plainToInstance(SaveCompanyProfileDto, {
          ...validFullPayload,
          currency,
        });
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.find((e) => e.property === 'currency')).toBeDefined();
      },
    );

    it.each([
      ['APRIL_TO_MARCH'],
      ['April to March'],
      ['JANUARY_TO_DECEMBER'],
      ['JULY_TO_JUNE'],
      ['OCTOBER_TO_SEPTEMBER'],
      ['2026/2027'],
      ['2026-2027'],
      ['2026'],
    ])('should accept valid financial year: "%s"', async (financialYear) => {
      const payload: any = { ...validFullPayload, financialYear };
      delete payload.financialYearStartMonth;
      const dto = plainToInstance(SaveCompanyProfileDto, payload);
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it.each([['INVALID'], ['2026/2025'], ['2025/2030'], ['13_MONTHS']])(
      'should reject invalid financial year: "%s"',
      async (financialYear) => {
        const payload: any = { ...validFullPayload, financialYear };
        delete payload.financialYearStartMonth;
        const dto = plainToInstance(SaveCompanyProfileDto, payload);
        const errors = await validate(dto);
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.find((e) => e.property === 'financialYear')).toBeDefined();
      },
    );

    it('should reject invalid postalCode, businessEmail, businessPhone, and website', async () => {
      const dto = plainToInstance(SaveCompanyProfileDto, {
        ...validFullPayload,
        postalCode: '123',
        businessEmail: 'bad-email',
        businessPhone: '1234',
        website: 'ftp://not-http',
      });
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toEqual(
        expect.arrayContaining([
          'postalCode',
          'businessEmail',
          'businessPhone',
          'website',
        ]),
      );
    });
  });
});
