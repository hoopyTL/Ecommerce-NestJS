import { Module } from '@nestjs/common'
import { PaymentModule } from '../payment/payment.module'
import { MaintenanceService } from './maintenance.service'

@Module({
  imports: [PaymentModule],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
