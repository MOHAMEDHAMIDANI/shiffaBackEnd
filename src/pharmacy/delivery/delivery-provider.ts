import { Injectable } from '@nestjs/common';
import { haversineKm } from '../matching/matching-math';
import { DeliveryProviderCode, PharmacyDeliveryEntity } from './entity/pharmacy-delivery.entity';

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * A way of getting a parcel from the pharmacy to the patient (plan step 09 §3).
 * New providers (Shiffa couriers, third parties) are added to the
 * DELIVERY_PROVIDERS token without touching DeliveriesService.
 */
export interface DeliveryProvider {
  readonly code: DeliveryProviderCode;
  quote(input: { pickup: LatLng | null; dropoff: LatLng | null; baseFee: number }): Promise<{ fee: number; etaMinutes: number | null }>;
  dispatch(delivery: PharmacyDeliveryEntity): Promise<void>;
  cancel(delivery: PharmacyDeliveryEntity): Promise<void>;
}

export const DELIVERY_PROVIDERS = Symbol('DELIVERY_PROVIDERS');

/** The pharmacy's own delivery person: flat fee from settings; assignment is manual. */
@Injectable()
export class InternalCourierProvider implements DeliveryProvider {
  readonly code = DeliveryProviderCode.INTERNAL;

  async quote(input: { pickup: LatLng | null; dropoff: LatLng | null; baseFee: number }) {
    // ~25 km/h in town + 10 min handover
    const km = input.pickup && input.dropoff ? haversineKm(input.pickup, input.dropoff) : null;
    return { fee: input.baseFee, etaMinutes: km === null ? null : Math.round((km / 25) * 60 + 10) };
  }

  async dispatch(): Promise<void> {
    // Nothing to call: the pharmacy assigns its own courier from the Dispensing page.
  }

  async cancel(): Promise<void> {}
}
