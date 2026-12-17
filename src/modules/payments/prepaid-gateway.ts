import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { PaymentGateway } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { Provider } from './provider';
import { Razorpay } from './razorpay';
import { Cashfree } from './cashfree';

@Injectable()
export class PrepaidGateway implements OnModuleInit {
  isReady = false;
  private readonly providers = new Map<PaymentGateway, Provider>();
  private readonly selected?: PaymentGateway;
  private readonly enabled: boolean = false;

  constructor(
    @Optional() config?: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    const get = (key: string) => config?.get<string>(key)?.trim() || '';
    if (get('PAYMENT_MODE') !== 'sandbox' || get('NODE_ENV') === 'production')
      return;
    const key = get('RAZORPAY_KEY_ID'),
      secret = get('RAZORPAY_KEY_SECRET'),
      webhook = get('RAZORPAY_WEBHOOK_SECRET');
    if (
      /^rzp_test_[a-zA-Z0-9]+$/.test(key) &&
      secret &&
      webhook &&
      secret !== webhook
    )
      this.providers.set('RAZORPAY', new Razorpay(key, secret, webhook));
    const appId = get('CASHFREE_APP_ID'),
      cfSecret = get('CASHFREE_SECRET_KEY'),
      probe = get('CASHFREE_PROBE_ORDER_ID');
    if (appId && cfSecret && probe)
      this.providers.set('CASHFREE', new Cashfree(appId, cfSecret, probe));
    this.selected = get('PAYMENT_GATEWAY') as PaymentGateway;
    this.enabled = get('PAYMENT_WEBHOOK_READY') === 'true';
  }

  onModuleInit() {
    return this.refresh();
  }

  @Cron('*/5 * * * *', { name: 'sandbox-payment-readiness' })
  async refresh() {
    try {
      if (!this.enabled || !this.selected || !this.prisma) return;
      const provider = this.get(this.selected);
      await this.prisma.gatewayNotification.findFirst({
        select: { digest: true },
      });
      this.isReady = await provider.probe();
    } catch {
      this.isReady = false;
    }
  }

  active() {
    if (!this.isReady || !this.selected)
      throw new AppError('PAYMENT_UNAVAILABLE');
    return this.get(this.selected);
  }

  // Existing sessions stay verifiable during a readiness failure or provider switch.
  get(gateway: PaymentGateway) {
    const provider = this.providers.get(gateway);
    if (!provider) throw new AppError('PAYMENT_UNAVAILABLE');
    return provider;
  }

  get configured() {
    return this.providers.size > 0;
  }
}
