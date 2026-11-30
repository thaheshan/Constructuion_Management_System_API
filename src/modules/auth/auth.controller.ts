import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  Ip,
  Headers,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { LogoutDto } from './dto/logout.dto';
import { RegisterDto } from './dto/register.dto';
import { CheckAvailabilityDto } from './dto/check-availability.dto';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  /**
   * POST /auth/register and /api/v1/auth/register
   * Creates a new user account safely with hashed password and initial refresh token.
   *
   * @throws 400 Bad Request if validation rules fail (weak password, invalid format, missing field)
   * @throws 409 Conflict if email, mobile, or NIC is already registered
   * @throws 429 Too Many Requests if registration rate limit is exceeded
   */
  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit(20, 60_000)
  @HttpCode(HttpStatus.CREATED)
  register(
    @Body() dto: RegisterDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.authService.register(dto, ip, userAgent);
  }

  /**
   * GET /auth/availability and /api/v1/auth/availability
   * Checks uniqueness/availability for email, mobile, or NIC prior to submission.
   *
   * @throws 400 Bad Request if no parameters are supplied or format is invalid
   * @throws 429 Too Many Requests if lookup rate limit is exceeded
   */
  @Get('availability')
  @UseGuards(RateLimitGuard)
  @RateLimit(30, 60_000)
  @HttpCode(HttpStatus.OK)
  checkAvailability(@Query() query: CheckAvailabilityDto) {
    return this.authService.checkAvailability(query);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.authService.login(dto, ip, userAgent);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refreshTokens(
    @Body() dto: RefreshTokenDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    return this.authService.refreshTokens(dto, ip, userAgent);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Body() dto: LogoutDto) {
    return this.authService.logout(dto);
  }
}
