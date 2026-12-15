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
import { UserCardService } from './card.service';
import { CreateCardDto, UpdateCardDto } from './dto/payment-method.dto';
import { SavedCardResource } from './payment-method.resource';

/**
 * Payments → Cards. Every route needs the bearer token.
 * Cards are saved by the payment gateway's token — never with the card number or CVV.
 */
@ApiTags('User / Cards')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('payments/cards')
export class UserCardController {
  constructor(private readonly cards: UserCardService) {}

  @ApiOperation({ summary: 'List saved cards' })
  @ApiResult(SavedCardResource, { list: true })
  @Get()
  @SuccessMessage('SAVED_CARDS_LOADED')
  async list(@CurrentUser() customer: AuthenticatedCustomer) {
    const rows = await this.cards.list(customer.id);
    return ResponseBuilder.success(SavedCardResource.collection(rows));
  }

  @ApiOperation({ summary: 'Get masked card details' })
  @ApiResult(SavedCardResource)
  @Get(':id')
  @SuccessMessage('SAVED_CARD_LOADED')
  async get(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.cards.get(customer.id, parseId(id));
    return ResponseBuilder.success(SavedCardResource.transform(row));
  }

  @ApiOperation({ summary: 'Save a gateway-tokenised card' })
  @ApiForm()
  @ApiResult(SavedCardResource)
  @Post()
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CARD_SAVED')
  async create(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: CreateCardDto,
  ) {
    const row = await this.cards.create(customer.id, dto);
    return ResponseBuilder.success(SavedCardResource.transform(row));
  }

  /** Nickname, cardholder name, default. */
  @ApiOperation({ summary: 'Edit card display details' })
  @ApiForm()
  @ApiResult(SavedCardResource)
  @Patch(':id')
  @UseInterceptors(NoFilesInterceptor())
  @SuccessMessage('CARD_UPDATED')
  async update(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: UpdateCardDto,
  ) {
    const row = await this.cards.update(customer.id, parseId(id), dto);
    return ResponseBuilder.success(SavedCardResource.transform(row));
  }

  @ApiOperation({ summary: 'Set the default card' })
  @ApiResult(SavedCardResource)
  @Patch(':id/default')
  @SuccessMessage('DEFAULT_CARD_SET')
  async setDefault(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.cards.setDefault(customer.id, parseId(id));
    return ResponseBuilder.success(SavedCardResource.transform(row));
  }

  @ApiOperation({ summary: 'Remove a saved card' })
  @ApiResult(IdResource)
  @Delete(':id')
  @SuccessMessage('CARD_REMOVED')
  async remove(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const row = await this.cards.remove(customer.id, parseId(id));
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
