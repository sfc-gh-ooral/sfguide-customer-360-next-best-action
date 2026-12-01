'use client';

import type { ReactNode } from 'react';
import { C360Provider } from '@/lib/c360-data';

export function Providers({ children }: { children: ReactNode }) {
  return <C360Provider>{children}</C360Provider>;
}
