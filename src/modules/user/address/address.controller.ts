import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { NoFilesInterceptor } from '@nestjs/platform-express';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { UserAddressService } from './address.service';
import {
  AddressRefDto,
  CreateAddressDto,
  UpdateAddressDto,
} from './dto/create-address.dto';

const customerId = (c: AuthenticatedCustomer) => BigInt(c.id);

function refId(dto: AddressRefDto): bigint {
  const raw = dto.id ?? dto.addressId;
  if (!raw) throw new AppError('ADDRESS_ID_REQUIRED', { field: 'id' });
  return parseId(raw);
}

/**
 * Customer delivery addresses. The POST …/delete, …/remove, …/default and …/set-default
 * aliases are kept for existing app builds; new code should use DELETE /:id and PATCH /:id/default.
 */
@UseGuards(UserJwtAuthGuard)
@Controller('user-api/addresses')
export class UserAddressController {
  constructor(private readonly addresses: UserAddressService) {}

  @Get()
  @SuccessMessage('ADDRESSES_LOADED')
  list(@CurrentUser() customer: AuthenticatedCustomer) {
    return this.addresses.list(customerId(customer));
  }

  @Get(':id')
  @SuccessMessage('ADDRESS_LOADED')
  get(@CurrentUser() customer: AuthenticatedCustomer, @Param('id') id: string) {
    return this.addresses.get(customerId(customer), parseId(id));
  }

  @Post()
  @UseInterceptors(NoFilesInterceptor())
  create(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: CreateAddressDto,
  ) {
    return this.addresses.create(customerId(customer), dto);
  }

  @Patch(':id')
  @UseInterceptors(NoFilesInterceptor())
  update(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.addresses.update(customerId(customer), parseId(id), dto);
  }

  @Put(':id')
  @UseInterceptors(NoFilesInterceptor())
  updatePut(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.addresses.update(customerId(customer), parseId(id), dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return this.addresses.remove(customerId(customer), parseId(id));
  }

  @Post(':id/delete')
  @HttpCode(HttpStatus.OK)
  removeByPath(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return this.addresses.remove(customerId(customer), parseId(id));
  }

  @Post(['delete', 'remove'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  removeByBody(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: AddressRefDto,
  ) {
    return this.addresses.remove(customerId(customer), refId(dto));
  }

  @Patch(':id/default')
  setDefault(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return this.addresses.setDefault(customerId(customer), parseId(id));
  }

  @Post(['default', 'set-default'])
  @UseInterceptors(NoFilesInterceptor())
  @HttpCode(HttpStatus.OK)
  setDefaultByBody(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: AddressRefDto,
  ) {
    return this.addresses.setDefault(customerId(customer), refId(dto));
  }
}
