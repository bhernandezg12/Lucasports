'use client';
import { use } from 'react';
import { OrderTracking } from '@/components/Checkout';
export default function PedidoPage({params}) {
  return <OrderTracking id={use(params).id}/>;
}
