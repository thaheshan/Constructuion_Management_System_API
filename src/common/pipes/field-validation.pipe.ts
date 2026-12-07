import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  ValidationError,
  ValidationPipe,
  ValidationPipeOptions,
} from '@nestjs/common';

export interface FieldValidationError {
  field: string;
  message: string;
  constraints?: string[];
}

export interface FieldErrorResponsePayload {
  statusCode: number;
  error: string;
  message: string;
  errors: FieldValidationError[];
  fieldErrors: Record<string, string[]>;
}

/**
 * Recursively flattens class-validator ValidationError trees into field-level entries.
 */
export function flattenValidationErrors(
  validationErrors: ValidationError[],
  parentPath = '',
): FieldValidationError[] {
  const result: FieldValidationError[] = [];

  for (const err of validationErrors) {
    const fieldPath = parentPath ? `${parentPath}.${err.property}` : err.property;

    if (err.constraints) {
      const constraintKeys = Object.keys(err.constraints);
      const messages = Object.values(err.constraints);
      for (const msg of messages) {
        result.push({
          field: fieldPath,
          message: msg,
          constraints: constraintKeys,
        });
      }
    }

    if (err.children && err.children.length > 0) {
      result.push(...flattenValidationErrors(err.children, fieldPath));
    }
  }

  return result;
}

/**
 * Builds a consistent field-level error payload containing both an ordered `errors` list
 * and a keyed `fieldErrors` lookup map for frontend form binding.
 */
export function buildFieldErrorPayload(
  items: FieldValidationError[],
  statusCode: number = HttpStatus.BAD_REQUEST,
  summaryMessage?: string,
): FieldErrorResponsePayload {
  const fieldErrors: Record<string, string[]> = {};

  for (const item of items) {
    if (!fieldErrors[item.field]) {
      fieldErrors[item.field] = [];
    }
    if (!fieldErrors[item.field].includes(item.message)) {
      fieldErrors[item.field].push(item.message);
    }
  }

  return {
    statusCode,
    error: statusCode === HttpStatus.CONFLICT ? 'Conflict' : 'Bad Request',
    message:
      summaryMessage ||
      (statusCode === HttpStatus.CONFLICT
        ? 'Conflicting statutory identifier'
        : 'Validation failed'),
    errors: items,
    fieldErrors,
  };
}

/**
 * Creates a BadRequestException formatted with field-level error metadata.
 */
export function createFieldBadRequestException(
  items: FieldValidationError[],
  summaryMessage = 'Validation failed',
): BadRequestException {
  return new BadRequestException(
    buildFieldErrorPayload(items, HttpStatus.BAD_REQUEST, summaryMessage),
  );
}

/**
 * Creates a ConflictException formatted with field-level error metadata.
 */
export function createFieldConflictException(
  items: FieldValidationError[],
  summaryMessage = 'One or more statutory fields are already registered',
): ConflictException {
  return new ConflictException(
    buildFieldErrorPayload(items, HttpStatus.CONFLICT, summaryMessage),
  );
}

/**
 * NestJS ValidationPipe configured with whitelist, auto-transformation, and structured
 * field-level error reporting (`errors` array + `fieldErrors` map).
 */
export class FieldValidationPipe extends ValidationPipe {
  constructor(options?: ValidationPipeOptions) {
    super({
      whitelist: true,
      transform: true,
      ...options,
      exceptionFactory: (validationErrors: ValidationError[]) => {
        const items = flattenValidationErrors(validationErrors);
        return createFieldBadRequestException(items, 'Validation failed');
      },
    });
  }
}
