'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Orders change from other phones and straight in the database, so a
          // screen shows what it has and always checks again: when it opens,
          // and on coming back to the app.
          queries: {
            staleTime: 0,
            gcTime: 5 * 60 * 1000, // 5 minutes — keeps data in cache
            refetchOnWindowFocus: true,
          },
          // Fail at once without internet. The default waits in silence and
          // saves later, or never if the app is closed first.
          mutations: { networkMode: 'always' },
        },
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  )
}
