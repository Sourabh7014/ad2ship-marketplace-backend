import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { ApiForm, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { CreateUpiDto, UpdateUpiDto } from './dto/payment-method.dto';
import { UpiIdResource } from './payment-method.resource';
import { UserUpiService } from './upi.service';

/** Payments → UPI: the customer's saved UPI IDs. Every route needs the bearer token. */
@ApiTags('User / UPI')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('payments/upi')
export class UserUpiController {
  constructor(private readonly upi: UserUpiService) {}

  @ApiOperation({ summary: 'List saved UPI IDs' })
  @ApiResult(UpiIdResource, { list: true })
  @Get()
  @SuccessMessage('UPI_IDS_LOADED')
  async list(@CurrentUser() customer: AuthenticatedCustomer) {
    const rows = await this.upi.list(customer.id);
    return ResponseBuilder.success(UpiIdResource.collection(rows));
  }

  @ApiOperation({ summary: 'Get a saved UPI ID' })
  @ApiResult(UpiIdResource)
  @Get(':id')
  @SuccessMessage('UPI_ID_LOADED')
  async get(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.upi.get(customer.id, parseId(id));
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

  @ApiOperation({ summary: 'Save a UPI ID' })
  @ApiForm()
  @ApiResult(UpiIdResource)
  @Post()
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('UPI_ID_SAVED')
  async create(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: CreateUpiDto,
  ) {
    const row = await this.upi.create(customer.id, dto);
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

  @ApiOperation({ summary: 'Edit a saved UPI ID' })
  @ApiForm()
  @ApiResult(UpiIdResource)
  @Patch(':id')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('UPI_ID_UPDATED')
  async update(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: UpdateUpiDto,
  ) {
    const row = await this.upi.update(customer.id, parseId(id), dto);
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

  @ApiOperation({ summary: 'Set the default UPI ID' })
  @ApiResult(UpiIdResource)
  @Patch(':id/default')
  @SuccessMessage('DEFAULT_UPI_ID_SET')
  async setDefault(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.upi.setDefault(customer.id, parseId(id));
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

  @ApiOperation({ summary: 'Remove a saved UPI ID' })
  @ApiResult(IdResource)
  @Delete(':id')
  @SuccessMessage('UPI_ID_REMOVED')
  async remove(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.upi.remove(customer.id, parseId(id));
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
