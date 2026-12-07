import {
  Controller,
  Post,
  Put,
  Get,
  Body,
  Req,
  Ip,
  Headers,
  UseGuards,
  UsePipes,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { OnboardingService } from './onboarding.service';
import { SaveOwnerDetailsDto } from './dto/save-owner-details.dto';
import { SaveCompanyProfileDto } from './dto/save-company-profile.dto';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { FieldValidationPipe } from '../../common/pipes/field-validation.pipe';

@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  /**
   * POST /onboarding/owner/details and /api/v1/onboarding/owner/details
   * Saves Step 1 Owner Details and stores an onboarding draft.
   * Open only when no Master Owner exists, or requires an authenticated Owner.
   */
  @Post('owner/details')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(OptionalJwtAuthGuard)
  async saveOwnerDetails(
    @Body() dto: SaveOwnerDetailsDto,
    @Req() req: any,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    const authenticatedUser = req.user ? { userId: req.user.userId, role: req.user.role } : undefined;
    return this.onboardingService.saveOwnerDetails(
      dto,
      authenticatedUser,
      ip,
      userAgent,
    );
  }

  /**
   * POST /onboarding/company and /api/v1/onboarding/company
   * Creates (or idempotently saves) the Owner's Step 2 company & statutory profile
   * and stores progress inside onboarding_drafts.
   *
   * @throws 400 Bad Request with field-level `errors` and `fieldErrors` on invalid formats
   * @throws 401 Unauthorized when JWT token is missing or invalid
   * @throws 403 Forbidden when authenticated user does not have Role.OWNER
   * @throws 409 Conflict with field-level errors if statutory IDs conflict with another company
   */
  @Post('company')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER)
  @UsePipes(new FieldValidationPipe())
  async saveCompanyProfile(
    @Body() dto: SaveCompanyProfileDto,
    @Req() req: any,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.onboardingService.saveCompanyProfile(dto, req.user.userId, ip, userAgent);
  }

  /**
   * PUT /onboarding/company and /api/v1/onboarding/company
   * Updates an already-saved Step 2 company & statutory profile for the authenticated Owner
   * and updates the stored onboarding draft.
   *
   * @throws 400 Bad Request with field-level `errors` and `fieldErrors` on invalid formats
   * @throws 401 Unauthorized when JWT token is missing or invalid
   * @throws 403 Forbidden when authenticated user does not have Role.OWNER
   * @throws 404 Not Found if company profile has not been created yet
   * @throws 409 Conflict with field-level errors if statutory IDs conflict with another company
   */
  @Put('company')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.OWNER)
  @UsePipes(new FieldValidationPipe())
  async updateCompanyProfile(
    @Body() dto: SaveCompanyProfileDto,
    @Req() req: any,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.onboardingService.updateCompanyProfile(dto, req.user.userId, ip, userAgent);
  }

  /**
   * GET /onboarding/draft and /api/v1/onboarding/draft
   * Resumes onboarding progress by returning stored draft for the authenticated user.
   * Requires valid JWT authentication to prevent account enumeration and data leakage.
   */
  @Get('draft')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async getDraft(@Req() req: any) {
    return this.onboardingService.getDraft(req.user.userId);
  }
}
