import { MantineProvider } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import type { ApiClient } from '../../src/web/data/client.ts'
import { ApiProvider } from '../../src/web/data/context.tsx'
import { cssVariablesResolver, theme } from '../../src/web/theme.ts'

export function Providers({ client, children }: { client: ApiClient; children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      defaultColorScheme="auto"
      env="test"
    >
      <Notifications />
      <QueryClientProvider client={queryClient}>
        <ApiProvider client={client}>{children}</ApiProvider>
      </QueryClientProvider>
    </MantineProvider>
  )
}

export function renderWithProviders(ui: ReactElement, client: ApiClient) {
  return render(<Providers client={client}>{ui}</Providers>)
}
