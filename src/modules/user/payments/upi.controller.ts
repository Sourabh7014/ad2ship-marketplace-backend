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
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { CreateUpiDto, UpdateUpiDto } from './dto/payment-method.dto';
import { UpiIdResource } from './payment-method.resource';
import { UserUpiService } from './upi.service';

/** Payments → UPI: the customer's saved UPI IDs. Every route needs the bearer token. */
@UseGuards(UserJwtAuthGuard)
@Controller('payments/upi')
export class UserUpiController {
  constructor(private readonly upi: UserUpiService) {}

  @Get()
  @SuccessMessage('UPI_IDS_LOADED')
  async list(@CurrentUser() customer: AuthenticatedCustomer) {
    const rows = await this.upi.list(customer.id);
    return ResponseBuilder.success(UpiIdResource.collection(rows));
  }

  @Get(':id')
  @SuccessMessage('UPI_ID_LOADED')
  async get(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.upi.get(customer.id, parseId(id));
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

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

  @Patch(':id/default')
  @SuccessMessage('DEFAULT_UPI_ID_SET')
  async setDefault(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.upi.setDefault(customer.id, parseId(id));
    return ResponseBuilder.success(UpiIdResource.transform(row));
  }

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
