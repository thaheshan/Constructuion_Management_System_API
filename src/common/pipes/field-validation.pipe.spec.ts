import { ArgumentMetadata, BadRequestException } from '@nestjs/common';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';
import {
  FieldValidationPipe,
  createFieldConflictException,
} from './field-validation.pipe';

class DummyChildDto {
  @IsNotEmpty({ message: 'City is required' })
  @IsString()
  city: string;
}

class DummyCompanyTestDto {
  @IsNotEmpty({ message: 'TIN number is required' })
  @MinLength(9, { message: 'TIN number must be at least 9 characters' })
  tinNumber: string;

  address?: DummyChildDto;
}

describe('FieldValidationPipe', () => {
  it('should format validation failures into structured errors and fieldErrors maps', async () => {
    const pipe = new FieldValidationPipe();
    const metadata: ArgumentMetadata = {
      type: 'body',
      metatype: DummyCompanyTestDto,
    };

    try {
      await pipe.transform({ tinNumber: '123' }, metadata);
      fail('Expected BadRequestException');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      const response = (err as BadRequestException).getResponse() as any;

      expect(response.statusCode).toBe(400);
      expect(response.error).toBe('Bad Request');
      expect(response.message).toBe('Validation failed');
      expect(Array.isArray(response.errors)).toBe(true);
      expect(response.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'tinNumber',
            message: 'TIN number must be at least 9 characters',
          }),
        ]),
      );
      expect(response.fieldErrors).toEqual({
        tinNumber: ['TIN number must be at least 9 characters'],
      });
    }
  });

  it('should build field-level 409 Conflict responses via createFieldConflictException', () => {
    const ex = createFieldConflictException([
      { field: 'tinNumber', message: 'A company with this TIN number is already registered.' },
      { field: 'epfNumber', message: 'A company with this EPF number is already registered.' },
    ]);

    const response = ex.getResponse() as any;
    expect(response.statusCode).toBe(409);
    expect(response.error).toBe('Conflict');
    expect(response.errors).toHaveLength(2);
    expect(response.fieldErrors).toEqual({
      tinNumber: ['A company with this TIN number is already registered.'],
      epfNumber: ['A company with this EPF number is already registered.'],
    });
  });
});
